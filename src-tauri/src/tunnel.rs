use crate::state::SharedState;
use serde::Serialize;
use std::net::SocketAddr;
use std::process::Stdio;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::time::timeout;

pub const TUNNEL_NETWORK: &str = "local2pub_net";
pub const TUNNEL_CONTAINER: &str = "local2pub-cloudflared";
pub const TUNNEL_IMAGE: &str = "cloudflare/cloudflared:latest";

#[derive(Debug, Clone, Serialize)]
pub struct TunnelLogPayload {
    pub timestamp: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TunnelStatusPayload {
    pub running: bool,
}

fn emit_log(app: &AppHandle, message: String) {
    let clean = message.trim_end_matches(&['\r', '\n'][..]).to_string();
    if clean.is_empty() {
        return;
    }
    let _ = app.emit(
        "tunnel-log",
        TunnelLogPayload {
            timestamp: current_time_hms(),
            message: clean,
        },
    );
}

fn current_time_hms() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let day_secs = secs % 86400;
    let h = day_secs / 3600;
    let m = (day_secs % 3600) / 60;
    let s = day_secs % 60;
    format!("{:02}:{:02}:{:02}", h, m, s)
}

fn set_running_status(app: &AppHandle, running: bool) {
    if let Some(state) = app.try_state::<SharedState>() {
        if let Ok(mut guard) = state.lock() {
            guard.tunnel_running = running;
            if !running {
                guard.sidecar_child = None;
            }
        }
    }
    let _ = app.emit("tunnel-status", TunnelStatusPayload { running });
}

fn run_docker_sync(args: &[&str]) -> Result<String, String> {
    let out = std::process::Command::new("docker")
        .args(args)
        .output()
        .map_err(|e| format!("Gagal menjalankan Docker CLI: {}", e))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() {
            format!("docker {:?} gagal", args)
        } else {
            err
        })
    }
}

pub fn ensure_tunnel_network() -> Result<(), String> {
    let inspect = std::process::Command::new("docker")
        .args(["network", "inspect", TUNNEL_NETWORK])
        .output()
        .map_err(|e| format!("Gagal memeriksa network Docker: {}", e))?;
    if inspect.status.success() {
        return Ok(());
    }
    run_docker_sync(&["network", "create", TUNNEL_NETWORK]).map(|_| ())
}

fn spawn_log_tailer(app: &AppHandle) {
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let child_res = Command::new("docker")
            .args(["logs", "-f", "--tail", "50", TUNNEL_CONTAINER])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();

        let Ok(mut child) = child_res else {
            return;
        };

        if let Some(stdout) = child.stdout.take() {
            let app_out = app_handle.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    emit_log(&app_out, line);
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let app_err = app_handle.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    emit_log(&app_err, line);
                }
            });
        }

        let _ = child.wait().await;
    });
}

/// Menjalankan `cloudflared` sebagai container di dalam jaringan `local2pub_net`
pub fn start_sidecar(app: &AppHandle, tunnel_token: &str) -> Result<(), String> {
    if tunnel_token.trim().is_empty() {
        return Err("Tunnel Run Token kosong. Lakukan Setup Awal terlebih dahulu.".to_string());
    }

    stop_sidecar(app);
    ensure_tunnel_network()?;

    let _ = run_docker_sync(&["rm", "-f", TUNNEL_CONTAINER]);

    emit_log(
        app,
        format!(
            "[local2pub] Menjalankan container {} di network {}...",
            TUNNEL_CONTAINER, TUNNEL_NETWORK
        ),
    );

    run_docker_sync(&[
        "run",
        "-d",
        "--name",
        TUNNEL_CONTAINER,
        "--restart",
        "unless-stopped",
        "--network",
        TUNNEL_NETWORK,
        "--add-host",
        "host.docker.internal:host-gateway",
        TUNNEL_IMAGE,
        "tunnel",
        "--no-autoupdate",
        "run",
        "--token",
        tunnel_token.trim(),
    ])?;

    set_running_status(app, true);
    spawn_log_tailer(app);
    Ok(())
}

/// Menghentikan container `cloudflared` jika sedang berjalan
pub fn stop_sidecar(app: &AppHandle) {
    let child_opt = if let Some(state) = app.try_state::<SharedState>() {
        if let Ok(mut guard) = state.lock() {
            guard.tunnel_running = false;
            guard.sidecar_child.take()
        } else {
            None
        }
    } else {
        None
    };

    if let Some(child) = child_opt {
        let _ = child.kill();
    }

    let _ = std::process::Command::new("docker")
        .args(["rm", "-f", TUNNEL_CONTAINER])
        .output();

    emit_log(app, "[local2pub] Tunnel container dihentikan.".to_string());
    let _ = app.emit("tunnel-status", TunnelStatusPayload { running: false });
}

/// Cek cepat apakah port lokal sedang aktif menerima koneksi TCP
pub async fn check_local_port(host: &str, port: u16) -> bool {
    let ip_str = if host.trim().is_empty()
        || host == "localhost"
        || host == "host.docker.internal"
    {
        "127.0.0.1"
    } else {
        host.trim()
    };

    let addr_str = format!("{}:{}", ip_str, port);
    let Ok(addr) = addr_str.parse::<SocketAddr>() else {
        return false;
    };

    matches!(
        timeout(Duration::from_millis(400), TcpStream::connect(addr)).await,
        Ok(Ok(_))
    )
}
