use crate::cloudflare_api;
use crate::docker::{self, DetectedPort};
use crate::state::{self, AppSettings, PersistedState, ServiceItem, SharedState};
use crate::tunnel;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct AppSnapshot {
    pub state: PersistedState,
    pub tunnel_running: bool,
    pub has_token: bool,
}

#[derive(Debug, Serialize)]
pub struct ServiceHealth {
    pub service_id: String,
    pub port_reachable: bool,
}

#[derive(Debug, Deserialize)]
pub struct AddServiceInput {
    pub name: String,
    pub source_type: String, // "local_port" | "docker_compose"
    pub protocol: Option<String>,
    pub local_host: Option<String>,
    pub local_port: u16,
    pub compose_path: Option<String>,
    pub zone_id: String,
    pub subdomain: String,
}

#[tauri::command]
pub fn get_app_snapshot(state: State<'_, SharedState>) -> Result<AppSnapshot, String> {
    let guard = state
        .lock()
        .map_err(|_| "Gagal mengunci runtime state".to_string())?;
    let has_token = state::get_api_token().is_ok() && state::get_tunnel_token().is_ok();
    Ok(AppSnapshot {
        state: guard.data.clone(),
        tunnel_running: guard.tunnel_running,
        has_token,
    })
}

#[tauri::command]
pub async fn setup_cloudflare(
    app: AppHandle,
    state: State<'_, SharedState>,
    api_token: String,
    custom_tunnel_name: Option<String>,
) -> Result<PersistedState, String> {
    let clean_token = api_token.trim().to_string();
    if clean_token.is_empty() {
        return Err("Cloudflare API Token tidak boleh kosong.".to_string());
    }

    let desired_tunnel_name = {
        let guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        custom_tunnel_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| guard.data.cloudflare.tunnel_name.clone())
    };

    let (meta, tunnel_run_token) =
        cloudflare_api::bootstrap_account_and_tunnel(&clean_token, &desired_tunnel_name).await?;

    state::save_secret_tokens(&clean_token, &tunnel_run_token)?;

    let snapshot = {
        let mut guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        guard.data.cloudflare = meta;
        state::save_persisted_state(&app, &guard.data)?;
        guard.data.clone()
    };

    Ok(snapshot)
}

#[tauri::command]
pub fn detect_docker_ports(compose_path: String) -> Result<Vec<DetectedPort>, String> {
    docker::detect_compose_ports(&compose_path)
}

fn resolve_target_host_for_service(
    source_type: &str,
    local_host: Option<&str>,
    compose_path: Option<&str>,
    local_port: u16,
) -> String {
    let explicit = local_host.map(str::trim).filter(|s| !s.is_empty());

    if source_type == "docker_compose" {
        if let Some(h) = explicit {
            if h != "127.0.0.1" && h != "localhost" {
                return h.to_string();
            }
        }
        if let Some(path) = compose_path {
            if let Ok(ports) = docker::detect_compose_ports(path) {
                if let Some(matched) = ports
                    .iter()
                    .find(|p| p.host_port == local_port || p.container_port == local_port)
                {
                    return matched
                        .container_name
                        .clone()
                        .unwrap_or_else(|| matched.service_name.clone());
                }
            }
        }
        return explicit.unwrap_or("127.0.0.1").to_string();
    }

    match explicit {
        Some("127.0.0.1") | Some("localhost") | None => "host.docker.internal".to_string(),
        Some(h) => h.to_string(),
    }
}

#[tauri::command]
pub async fn add_service(
    app: AppHandle,
    state: State<'_, SharedState>,
    input: AddServiceInput,
) -> Result<PersistedState, String> {
    if input.local_port == 0 {
        return Err("Port lokal tidak valid.".to_string());
    }

    let sub_clean = input
        .subdomain
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if sub_clean.is_empty() {
        return Err("Subdomain tidak boleh kosong.".to_string());
    }

    if input.source_type == "docker_compose" {
        let path = input
            .compose_path
            .as_deref()
            .ok_or_else(|| "Folder proyek Docker Compose wajib dipilih.".to_string())?;
        docker::start_compose_project(path).await?;
    }

    let resolved_host = resolve_target_host_for_service(
        &input.source_type,
        input.local_host.as_deref(),
        input.compose_path.as_deref(),
        input.local_port,
    );

    let (api_token, account_id, tunnel_id, domain) = {
        let guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        let cf = &guard.data.cloudflare;
        if cf.account_id.is_empty() || cf.tunnel_id.is_empty() {
            return Err("Setup Awal Cloudflare belum selesai.".to_string());
        }
        let zone = cf
            .zones
            .iter()
            .find(|z| z.zone_id == input.zone_id)
            .ok_or_else(|| "Domain (Zone) yang dipilih tidak ditemukan.".to_string())?;
        let token = state::get_api_token()?;
        (
            token,
            cf.account_id.clone(),
            cf.tunnel_id.clone(),
            zone.domain.clone(),
        )
    };

    let full_hostname = if sub_clean == "@" || sub_clean == domain {
        domain
    } else if sub_clean.ends_with(&format!(".{}", domain)) {
        sub_clean.clone()
    } else {
        format!("{}.{}", sub_clean, domain)
    };

    let dns_record_id =
        cloudflare_api::ensure_cname_record(&api_token, &input.zone_id, &full_hostname, &tunnel_id)
            .await?;

    let mut new_service = ServiceItem {
        id: format!("svc_{}", Uuid::new_v4()),
        name: if input.name.trim().is_empty() {
            format!("Port {}", input.local_port)
        } else {
            input.name.trim().to_string()
        },
        source_type: input.source_type,
        protocol: input.protocol.unwrap_or_else(|| "http".to_string()),
        local_host: resolved_host,
        local_port: input.local_port,
        compose_path: input.compose_path,
        zone_id: input.zone_id,
        subdomain: sub_clean,
        full_hostname,
        dns_record_id: Some(dns_record_id),
        enabled: true,
        sync_error: None,
    };

    let services_snapshot = {
        let mut guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        guard.data.services.push(new_service.clone());
        guard.data.services.clone()
    };

    if let Err(err) =
        cloudflare_api::sync_ingress_rules(&api_token, &account_id, &tunnel_id, &services_snapshot)
            .await
    {
        new_service.enabled = false;
        new_service.sync_error = Some(err.clone());

        let mut guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        if let Some(existing) = guard
            .data
            .services
            .iter_mut()
            .find(|s| s.id == new_service.id)
        {
            *existing = new_service;
        }
        let _ = state::save_persisted_state(&app, &guard.data);
        return Err(format!(
            "DNS CNAME berhasil dibuat, tetapi sync Ingress gagal: {}",
            err
        ));
    }

    let final_state = {
        let guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        state::save_persisted_state(&app, &guard.data)?;
        guard.data.clone()
    };

    Ok(final_state)
}

#[tauri::command]
pub async fn toggle_service(
    app: AppHandle,
    state: State<'_, SharedState>,
    service_id: String,
    enabled: bool,
) -> Result<PersistedState, String> {
    let api_token = state::get_api_token()?;

    let (account_id, tunnel_id, services_snapshot, previous_enabled) = {
        let mut guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        let account_id = guard.data.cloudflare.account_id.clone();
        let tunnel_id = guard.data.cloudflare.tunnel_id.clone();

        let svc = guard
            .data
            .services
            .iter_mut()
            .find(|s| s.id == service_id)
            .ok_or_else(|| "Service tidak ditemukan.".to_string())?;

        let prev = svc.enabled;
        svc.enabled = enabled;
        svc.sync_error = None;
        (account_id, tunnel_id, guard.data.services.clone(), prev)
    };

    if let Err(err) =
        cloudflare_api::sync_ingress_rules(&api_token, &account_id, &tunnel_id, &services_snapshot)
            .await
    {
        let mut guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        if let Some(svc) = guard.data.services.iter_mut().find(|s| s.id == service_id) {
            svc.enabled = previous_enabled;
            svc.sync_error = Some(err.clone());
        }
        return Err(err);
    }

    let final_state = {
        let guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        state::save_persisted_state(&app, &guard.data)?;
        guard.data.clone()
    };

    Ok(final_state)
}

#[tauri::command]
pub async fn delete_service(
    app: AppHandle,
    state: State<'_, SharedState>,
    service_id: String,
) -> Result<PersistedState, String> {
    let api_token = state::get_api_token()?;

    let (account_id, tunnel_id, removed_svc, remaining_services) = {
        let mut guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        let account_id = guard.data.cloudflare.account_id.clone();
        let tunnel_id = guard.data.cloudflare.tunnel_id.clone();

        let idx = guard
            .data
            .services
            .iter()
            .position(|s| s.id == service_id)
            .ok_or_else(|| "Service tidak ditemukan.".to_string())?;
        let removed = guard.data.services.remove(idx);
        (
            account_id,
            tunnel_id,
            removed,
            guard.data.services.clone(),
        )
    };

    cloudflare_api::sync_ingress_rules(&api_token, &account_id, &tunnel_id, &remaining_services)
        .await?;

    if let Some(dns_id) = removed_svc.dns_record_id {
        cloudflare_api::delete_dns_record(&api_token, &removed_svc.zone_id, &dns_id).await?;
    }

    let final_state = {
        let guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        state::save_persisted_state(&app, &guard.data)?;
        guard.data.clone()
    };

    Ok(final_state)
}

#[tauri::command]
pub fn start_tunnel(app: AppHandle) -> Result<(), String> {
    let tunnel_token = state::get_tunnel_token()?;
    tunnel::start_sidecar(&app, &tunnel_token)
}

#[tauri::command]
pub fn stop_tunnel(app: AppHandle) -> Result<(), String> {
    tunnel::stop_sidecar(&app);
    Ok(())
}

#[tauri::command]
pub async fn check_services_health(
    state: State<'_, Mutex<crate::state::AppRuntimeState>>,
) -> Result<Vec<ServiceHealth>, String> {
    let targets: Vec<(String, String, u16)> = {
        let guard = state
            .lock()
            .map_err(|_| "Gagal mengunci runtime state".to_string())?;
        guard
            .data
            .services
            .iter()
            .map(|s| (s.id.clone(), s.local_host.clone(), s.local_port))
            .collect()
    };

    let mut results = Vec::with_capacity(targets.len());
    for (id, host, port) in targets {
        let reachable = tunnel::check_local_port(&host, port).await;
        results.push(ServiceHealth {
            service_id: id,
            port_reachable: reachable,
        });
    }
    Ok(results)
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, SharedState>,
    settings: AppSettings,
) -> Result<PersistedState, String> {
    let autostart = app.autolaunch();
    if settings.auto_start_on_boot {
        let _ = autostart.enable();
    } else {
        let _ = autostart.disable();
    }

    let mut guard = state
        .lock()
        .map_err(|_| "Gagal mengunci runtime state".to_string())?;
    guard.data.settings = settings;
    state::save_persisted_state(&app, &guard.data)?;
    Ok(guard.data.clone())
}

#[tauri::command]
pub fn scan_compose_projects(
    roots: Vec<String>,
    max_depth: Option<usize>,
) -> Result<Vec<crate::docker::ScannedProject>, String> {
    if roots.is_empty() {
        return Err("Masukkan minimal satu folder root untuk di-scan.".to_string());
    }
    Ok(crate::docker::scan_compose_roots(&roots, max_depth.unwrap_or(2)))
}
