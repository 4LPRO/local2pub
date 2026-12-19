use serde::{Deserialize, Serialize};
use serde_yaml::Value;
use std::path::{Path, PathBuf};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedPort {
    pub service_name: String,
    pub container_name: Option<String>,
    pub host_port: u16,
    pub container_port: u16,
}

/// Menormalkan input path (bisa berupa folder proyek atau langsung file compose)
pub fn resolve_compose_file(input_path: &str) -> Result<PathBuf, String> {
    let p = Path::new(input_path.trim());
    if !p.exists() {
        return Err(format!("Path Docker Compose tidak ditemukan: {}", input_path));
    }

    if p.is_file() {
        return Ok(p.to_path_buf());
    }

    let candidates = [
        "compose.yaml",
        "compose.yml",
        "docker-compose.yaml",
        "docker-compose.yml",
    ];

    for name in candidates {
        let candidate = p.join(name);
        if candidate.exists() && candidate.is_file() {
            return Ok(candidate);
        }
    }

    Err(format!(
        "Tidak ditemukan file compose.yaml / docker-compose.yml di dalam folder: {}",
        input_path
    ))
}

fn parse_port_string(raw: &str) -> Option<(u16, u16)> {
    let without_proto = raw.split('/').next()?.trim();
    let parts: Vec<&str> = without_proto.split(':').collect();
    match parts.len() {
        2 => {
            let host = parts[0].parse::<u16>().ok()?;
            let container = parts[1].parse::<u16>().ok()?;
            Some((host, container))
        }
        3 => {
            let host = parts[1].parse::<u16>().ok()?;
            let container = parts[2].parse::<u16>().ok()?;
            Some((host, container))
        }
        1 => {
            let port = parts[0].parse::<u16>().ok()?;
            Some((port, port))
        }
        _ => None,
    }
}

/// Membaca file Docker Compose dan mendeteksi daftar port + container_name yang dipetakan
pub fn detect_compose_ports(input_path: &str) -> Result<Vec<DetectedPort>, String> {
    let compose_file = resolve_compose_file(input_path)?;
    let content = std::fs::read_to_string(&compose_file)
        .map_err(|e| format!("Gagal membaca {:?}: {}", compose_file, e))?;

    let yaml: Value = serde_yaml::from_str(&content)
        .map_err(|e| format!("Gagal parsing YAML Compose: {}", e))?;

    let mut detected = Vec::new();

    let Some(services) = yaml.get("services").and_then(|s| s.as_mapping()) else {
        return Ok(detected);
    };

    for (svc_key, svc_val) in services {
        let service_name = svc_key.as_str().unwrap_or("service").to_string();
        let container_name = svc_val
            .get("container_name")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let Some(ports_seq) = svc_val.get("ports").and_then(|p| p.as_sequence()) else {
            continue;
        };

        for item in ports_seq {
            match item {
                Value::String(s) => {
                    if let Some((host_port, container_port)) = parse_port_string(s) {
                        detected.push(DetectedPort {
                            service_name: service_name.clone(),
                            container_name: container_name.clone(),
                            host_port,
                            container_port,
                        });
                    }
                }
                Value::Number(n) => {
                    if let Some(p) = n.as_u64().and_then(|v| u16::try_from(v).ok()) {
                        detected.push(DetectedPort {
                            service_name: service_name.clone(),
                            container_name: container_name.clone(),
                            host_port: p,
                            container_port: p,
                        });
                    }
                }
                Value::Mapping(m) => {
                    let published = m
                        .get(&Value::String("published".to_string()))
                        .and_then(|v| match v {
                            Value::Number(n) => n.as_u64().and_then(|x| u16::try_from(x).ok()),
                            Value::String(s) => s.parse::<u16>().ok(),
                            _ => None,
                        });
                    let target = m
                        .get(&Value::String("target".to_string()))
                        .and_then(|v| match v {
                            Value::Number(n) => n.as_u64().and_then(|x| u16::try_from(x).ok()),
                            Value::String(s) => s.parse::<u16>().ok(),
                            _ => None,
                        });

                    if let (Some(host_port), Some(container_port)) = (published, target) {
                        detected.push(DetectedPort {
                            service_name: service_name.clone(),
                            container_name: container_name.clone(),
                            host_port,
                            container_port,
                        });
                    }
                }
                _ => {}
            }
        }
    }

    Ok(detected)
}

/// Menyambungkan semua container aktif dari proyek Compose ke jaringan tunnel bersama
pub async fn attach_compose_to_network(input_path: &str, network: &str) -> Result<(), String> {
    let compose_file = resolve_compose_file(input_path)?;
    let workdir = compose_file
        .parent()
        .ok_or_else(|| "Folder proyek Compose tidak valid".to_string())?;

    let _ = Command::new("docker")
        .args(["network", "create", network])
        .output()
        .await;

    let ps_out = Command::new("docker")
        .args(["compose", "ps", "-q"])
        .current_dir(workdir)
        .output()
        .await
        .map_err(|e| format!("Gagal mengecek container Compose: {}", e))?;

    if !ps_out.status.success() {
        return Ok(());
    }

    let ids_raw = String::from_utf8_lossy(&ps_out.stdout);
    for id in ids_raw.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let _ = Command::new("docker")
            .args(["network", "connect", network, id])
            .output()
            .await;
    }
    Ok(())
}

/// Menjalankan `docker compose up -d --build` pada folder proyek
pub async fn start_compose_project(input_path: &str) -> Result<(), String> {
    let compose_file = resolve_compose_file(input_path)?;
    let workdir = compose_file
        .parent()
        .ok_or_else(|| "Folder proyek Compose tidak valid".to_string())?;

    let output = Command::new("docker")
        .args(["compose", "up", "-d", "--build"])
        .current_dir(workdir)
        .output()
        .await
        .map_err(|e| format!("Gagal menjalankan Docker CLI (pastikan Docker aktif): {}", e))?;

    if output.status.success() {
        let _ = attach_compose_to_network(input_path, crate::tunnel::TUNNEL_NETWORK).await;
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            "docker compose up -d --build gagal".to_string()
        } else {
            format!("docker compose up -d --build gagal: {}", stderr)
        })
    }
}

/// Menghentikan container proyek dengan `docker compose down`
pub async fn stop_compose_project(input_path: &str) -> Result<(), String> {
    let compose_file = resolve_compose_file(input_path)?;
    let workdir = compose_file
        .parent()
        .ok_or_else(|| "Folder proyek Compose tidak valid".to_string())?;

    let output = Command::new("docker")
        .args(["compose", "down"])
        .current_dir(workdir)
        .output()
        .await
        .map_err(|e| format!("Gagal menjalankan Docker CLI: {}", e))?;

    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(format!("docker compose down gagal: {}", stderr))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedProject {
    pub name: String,
    pub compose_path: String,
    pub ports: Vec<DetectedPort>,
    pub db_ports: Vec<u16>,
}

const DB_PORTS: [u16; 4] = [5432, 3306, 6379, 27017];
const SKIP_DIRS: [&str; 6] = [
    ".git",
    "node_modules",
    "target",
    "vendor",
    "__pycache__",
    ".venv",
];

fn scan_dir_recursive(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    out: &mut Vec<ScannedProject>,
) {
    if depth > max_depth {
        return;
    }

    if let Ok(compose_file) = resolve_compose_file(dir.to_string_lossy().as_ref()) {
        let ports =
            detect_compose_ports(compose_file.to_string_lossy().as_ref()).unwrap_or_default();
        let db_ports: Vec<u16> = ports
            .iter()
            .map(|p| p.host_port)
            .filter(|port| DB_PORTS.contains(port))
            .collect();

        let name = dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("project")
            .to_string();

        out.push(ScannedProject {
            name,
            compose_path: compose_file.to_string_lossy().to_string(),
            ports,
            db_ports,
        });
        return;
    }

    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let dir_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if SKIP_DIRS.contains(&dir_name) {
            continue;
        }
        scan_dir_recursive(&path, depth + 1, max_depth, out);
    }
}

pub fn scan_compose_roots(roots: &[String], max_depth: usize) -> Vec<ScannedProject> {
    let mut projects = Vec::new();
    for root in roots {
        let p = Path::new(root.trim());
        if p.exists() && p.is_dir() {
            scan_dir_recursive(p, 0, max_depth, &mut projects);
        }
    }
    projects.sort_by(|a, b| a.name.cmp(&b.name));
    projects.dedup_by(|a, b| a.compose_path == b.compose_path);
    projects
}
