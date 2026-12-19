use keyring::Entry;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tauri_plugin_shell::process::CommandChild;

const KEYRING_SERVICE: &str = "com.local2pub.app";
const KEY_API_TOKEN: &str = "cloudflare_api_token";
const KEY_TUNNEL_TOKEN: &str = "cloudflare_tunnel_token";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZoneInfo {
    pub zone_id: String,
    pub domain: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CloudflareMeta {
    pub account_id: String,
    pub account_name: String,
    pub tunnel_id: String,
    pub tunnel_name: String,
    pub zones: Vec<ZoneInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub auto_start_on_boot: bool,
    pub auto_connect_on_launch: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            auto_start_on_boot: false,
            auto_connect_on_launch: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceItem {
    pub id: String,
    pub name: String,
    pub source_type: String, // "local_port" | "docker_compose"
    pub protocol: String,    // "http" | "https"
    pub local_host: String,  // default "127.0.0.1"
    pub local_port: u16,
    pub compose_path: Option<String>,
    pub zone_id: String,
    pub subdomain: String,
    pub full_hostname: String,
    pub dns_record_id: Option<String>,
    pub enabled: bool,
    pub sync_error: Option<String>,
}

/// Struktur JSON yang disimpan ke disk (state.json)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedState {
    pub version: u32,
    pub device_name: String,
    pub cloudflare: CloudflareMeta,
    pub settings: AppSettings,
    pub services: Vec<ServiceItem>,
}

impl Default for PersistedState {
    fn default() -> Self {
        let raw_host = hostname::get()
            .ok()
            .and_then(|h| h.into_string().ok())
            .unwrap_or_else(|| "linux-dev".to_string());

        let clean_host: String = raw_host
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() {
                    c.to_ascii_lowercase()
                } else {
                    '-'
                }
            })
            .collect();

        Self {
            version: 1,
            device_name: clean_host.clone(),
            cloudflare: CloudflareMeta {
                tunnel_name: format!("local2pub-{}", clean_host),
                ..Default::default()
            },
            settings: AppSettings::default(),
            services: Vec::new(),
        }
    }
}

/// Runtime State di memori RAM aplikasi (termasuk handle proses sidecar cloudflared)
pub struct AppRuntimeState {
    pub data: PersistedState,
    pub tunnel_running: bool,
    pub sidecar_child: Option<CommandChild>,
}

impl Default for AppRuntimeState {
    fn default() -> Self {
        Self {
            data: PersistedState::default(),
            tunnel_running: false,
            sidecar_child: None,
        }
    }
}

pub type SharedState = Mutex<AppRuntimeState>;

// ================= HELPER FILE STATE.JSON =================

fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Gagal mendapatkan direktori config OS: {}", e))?;

    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Gagal membuat folder config {:?}: {}", dir, e))?;
    }
    Ok(dir.join("state.json"))
}

pub fn load_persisted_state(app: &AppHandle) -> PersistedState {
    if let Ok(path) = state_file_path(app) {
        if path.exists() {
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(parsed) = serde_json::from_str::<PersistedState>(&raw) {
                    return parsed;
                }
            }
        }
    }
    PersistedState::default()
}

pub fn save_persisted_state(app: &AppHandle, state: &PersistedState) -> Result<(), String> {
    let path = state_file_path(app)?;
    let json_str = serde_json::to_string_pretty(state)
        .map_err(|e| format!("Gagal serialisasi state.json: {}", e))?;
    fs::write(&path, json_str)
        .map_err(|e| format!("Gagal menyimpan state.json ke {:?}: {}", path, e))?;
    Ok(())
}

// ================= HELPER OS KEYRING (TOKEN RAHASIA) =================

pub fn save_secret_tokens(api_token: &str, tunnel_token: &str) -> Result<(), String> {
    let api_entry = Entry::new(KEYRING_SERVICE, KEY_API_TOKEN)
        .map_err(|e| format!("Keyring init error (api_token): {}", e))?;
    api_entry
        .set_password(api_token)
        .map_err(|e| format!("Gagal menyimpan API Token ke OS Keyring: {}", e))?;

    let tunnel_entry = Entry::new(KEYRING_SERVICE, KEY_TUNNEL_TOKEN)
        .map_err(|e| format!("Keyring init error (tunnel_token): {}", e))?;
    tunnel_entry
        .set_password(tunnel_token)
        .map_err(|e| format!("Gagal menyimpan Tunnel Token ke OS Keyring: {}", e))?;

    Ok(())
}

pub fn get_api_token() -> Result<String, String> {
    let entry = Entry::new(KEYRING_SERVICE, KEY_API_TOKEN)
        .map_err(|e| format!("Keyring init error: {}", e))?;
    entry
        .get_password()
        .map_err(|_| "API Token belum diatur di OS Keyring".to_string())
}

pub fn get_tunnel_token() -> Result<String, String> {
    let entry = Entry::new(KEYRING_SERVICE, KEY_TUNNEL_TOKEN)
        .map_err(|e| format!("Keyring init error: {}", e))?;
    entry
        .get_password()
        .map_err(|_| "Tunnel Run Token belum tersedia di OS Keyring".to_string())
}
