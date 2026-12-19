use crate::state::{CloudflareMeta, ServiceItem, ZoneInfo};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};

const CF_API_BASE: &str = "https://api.cloudflare.com/client/v4";

#[derive(Debug, Deserialize)]
struct CfResponse<T> {
    success: bool,
    errors: Vec<CfError>,
    result: Option<T>,
}

#[derive(Debug, Deserialize)]
struct CfError {
    code: i64,
    message: String,
}

#[derive(Debug, Deserialize)]
struct TokenVerifyResult {
    status: String,
}

#[derive(Debug, Deserialize)]
struct ZoneAccount {
    id: String,
    name: String,
}

#[derive(Debug, Deserialize)]
struct ZoneItem {
    id: String,
    name: String,
    account: ZoneAccount,
}

#[derive(Debug, Deserialize)]
struct TunnelItem {
    id: String,
    #[allow(dead_code)]
    name: String,
}

#[derive(Debug, Deserialize)]
struct DnsRecordItem {
    id: String,
    name: String,
    content: String,
}

fn format_cf_errors(errors: &[CfError]) -> String {
    if errors.is_empty() {
        return "Request ke Cloudflare API gagal tanpa detail pesan".to_string();
    }
    errors
        .iter()
        .map(|e| format!("[{}] {}", e.code, e.message))
        .collect::<Vec<_>>()
        .join("; ")
}

fn build_client() -> Result<Client, String> {
    Client::builder()
        .user_agent("local2pub/0.1.0")
        .build()
        .map_err(|e| format!("Gagal inisialisasi HTTP client: {}", e))
}

/// 1. Verifikasi API Token aktif
pub async fn verify_token(api_token: &str) -> Result<(), String> {
    let client = build_client()?;
    let url = format!("{}/user/tokens/verify", CF_API_BASE);

    let resp: CfResponse<TokenVerifyResult> = client
        .get(&url)
        .bearer_auth(api_token)
        .send()
        .await
        .map_err(|e| format!("Gagal menghubungi Cloudflare: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Respons verifikasi token tidak valid: {}", e))?;

    if !resp.success {
        return Err(format!("Token tidak valid: {}", format_cf_errors(&resp.errors)));
    }

    match resp.result {
        Some(r) if r.status == "active" => Ok(()),
        Some(r) => Err(format!("Status API Token tidak aktif ({})", r.status)),
        None => Err("Hasil verifikasi token kosong".to_string()),
    }
}

/// 2. Auto-discovery Account ID dan semua Domain (Zones) aktif milik pengguna
pub async fn fetch_zones_and_account(
    api_token: &str,
) -> Result<(String, String, Vec<ZoneInfo>), String> {
    let client = build_client()?;
    let url = format!("{}/zones?status=active&per_page=50", CF_API_BASE);

    let resp: CfResponse<Vec<ZoneItem>> = client
        .get(&url)
        .bearer_auth(api_token)
        .send()
        .await
        .map_err(|e| format!("Gagal mengambil daftar domain: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca daftar domain: {}", e))?;

    if !resp.success {
        return Err(format!(
            "Gagal akses Zones (pastikan token punya izin Zone -> DNS -> Edit): {}",
            format_cf_errors(&resp.errors)
        ));
    }

    let items = resp.result.unwrap_or_default();
    if items.is_empty() {
        return Err(
            "Tidak ada domain aktif yang ditemukan pada akun Cloudflare untuk token ini."
                .to_string(),
        );
    }

    let account_id = items[0].account.id.clone();
    let account_name = items[0].account.name.clone();
    let zones = items
        .into_iter()
        .map(|z| ZoneInfo {
            zone_id: z.id,
            domain: z.name,
        })
        .collect();

    Ok((account_id, account_name, zones))
}

/// 3. Cari Tunnel perangkat ini atau buat baru secara otomatis (config_src = cloudflare)
pub async fn ensure_tunnel(
    api_token: &str,
    account_id: &str,
    tunnel_name: &str,
) -> Result<String, String> {
    let client = build_client()?;
    let list_url = format!("{}/accounts/{}/cfd_tunnel", CF_API_BASE, account_id);

    let list_resp: CfResponse<Vec<TunnelItem>> = client
        .get(&list_url)
        .bearer_auth(api_token)
        .query(&[("name", tunnel_name), ("is_deleted", "false")])
        .send()
        .await
        .map_err(|e| format!("Gagal mengecek tunnel eksisting: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca daftar tunnel: {}", e))?;

    if !list_resp.success {
        return Err(format!(
            "Gagal akses Cloudflare Tunnel (pastikan izin Account -> Cloudflare Tunnel -> Edit aktif): {}",
            format_cf_errors(&list_resp.errors)
        ));
    }

    if let Some(existing) = list_resp
        .result
        .unwrap_or_default()
        .into_iter()
        .find(|t| t.name == tunnel_name)
    {
        return Ok(existing.id);
    }

    let create_resp: CfResponse<TunnelItem> = client
        .post(&list_url)
        .bearer_auth(api_token)
        .json(&json!({
            "name": tunnel_name,
            "config_src": "cloudflare"
        }))
        .send()
        .await
        .map_err(|e| format!("Gagal membuat tunnel baru: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca respons pembuatan tunnel: {}", e))?;

    if !create_resp.success {
        return Err(format!(
            "Gagal membuat tunnel '{}': {}",
            tunnel_name,
            format_cf_errors(&create_resp.errors)
        ));
    }

    create_resp
        .result
        .map(|t| t.id)
        .ok_or_else(|| "Tunnel berhasil dibuat tetapi ID tidak ditemukan".to_string())
}

/// 4. Ambil Run Token untuk sidecar `cloudflared tunnel run --token <TOKEN>`
pub async fn get_tunnel_run_token(
    api_token: &str,
    account_id: &str,
    tunnel_id: &str,
) -> Result<String, String> {
    let client = build_client()?;
    let url = format!(
        "{}/accounts/{}/cfd_tunnel/{}/token",
        CF_API_BASE, account_id, tunnel_id
    );

    let resp: CfResponse<String> = client
        .get(&url)
        .bearer_auth(api_token)
        .send()
        .await
        .map_err(|e| format!("Gagal mengambil tunnel run token: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca tunnel run token: {}", e))?;

    if !resp.success {
        return Err(format!(
            "Gagal mengambil tunnel token: {}",
            format_cf_errors(&resp.errors)
        ));
    }

    resp.result
        .ok_or_else(|| "Tunnel run token kosong dari Cloudflare".to_string())
}

/// Paket onboarding satu pintu
pub async fn bootstrap_account_and_tunnel(
    api_token: &str,
    desired_tunnel_name: &str,
) -> Result<(CloudflareMeta, String), String> {
    verify_token(api_token).await?;
    let (account_id, account_name, zones) = fetch_zones_and_account(api_token).await?;
    let tunnel_id = ensure_tunnel(api_token, &account_id, desired_tunnel_name).await?;
    let tunnel_run_token = get_tunnel_run_token(api_token, &account_id, &tunnel_id).await?;

    let meta = CloudflareMeta {
        account_id,
        account_name,
        tunnel_id,
        tunnel_name: desired_tunnel_name.to_string(),
        zones,
    };

    Ok((meta, tunnel_run_token))
}

/// 5. Cek konflik DNS & buat CNAME otomatis ke <tunnel_id>.cfargotunnel.com
pub async fn ensure_cname_record(
    api_token: &str,
    zone_id: &str,
    full_hostname: &str,
    tunnel_id: &str,
) -> Result<String, String> {
    let client = build_client()?;
    let target_cname = format!("{}.cfargotunnel.com", tunnel_id);
    let list_url = format!("{}/zones/{}/dns_records", CF_API_BASE, zone_id);

    let check_resp: CfResponse<Vec<DnsRecordItem>> = client
        .get(&list_url)
        .bearer_auth(api_token)
        .query(&[("name", full_hostname)])
        .send()
        .await
        .map_err(|e| format!("Gagal mengecek DNS record: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca respons DNS record: {}", e))?;

    if !check_resp.success {
        return Err(format!(
            "Gagal mengecek DNS {}: {}",
            full_hostname,
            format_cf_errors(&check_resp.errors)
        ));
    }

    if let Some(existing) = check_resp.result.unwrap_or_default().into_iter().next() {
        if existing.content.eq_ignore_ascii_case(&target_cname) {
            return Ok(existing.id);
        }
        return Err(format!(
            "Konflik DNS: '{}' sudah dipakai dan mengarah ke '{}'.",
            existing.name, existing.content
        ));
    }

    let create_resp: CfResponse<DnsRecordItem> = client
        .post(&list_url)
        .bearer_auth(api_token)
        .json(&json!({
            "type": "CNAME",
            "name": full_hostname,
            "content": target_cname,
            "proxied": true,
            "comment": "Managed automatically by local2pub"
        }))
        .send()
        .await
        .map_err(|e| format!("Gagal membuat DNS CNAME: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca respons pembuatan DNS: {}", e))?;

    if !create_resp.success {
        return Err(format!(
            "Gagal membuat DNS CNAME '{}': {}",
            full_hostname,
            format_cf_errors(&create_resp.errors)
        ));
    }

    create_resp
        .result
        .map(|r| r.id)
        .ok_or_else(|| "DNS CNAME terbuat tetapi record ID kosong".to_string())
}

/// 6. Hapus DNS CNAME saat service dihapus permanen
pub async fn delete_dns_record(
    api_token: &str,
    zone_id: &str,
    dns_record_id: &str,
) -> Result<(), String> {
    let client = build_client()?;
    let url = format!(
        "{}/zones/{}/dns_records/{}",
        CF_API_BASE, zone_id, dns_record_id
    );

    let resp: CfResponse<Value> = client
        .delete(&url)
        .bearer_auth(api_token)
        .send()
        .await
        .map_err(|e| format!("Gagal menghapus DNS record: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca respons hapus DNS: {}", e))?;

    if !resp.success && !resp.errors.iter().any(|e| e.code == 81044) {
        return Err(format!(
            "Gagal menghapus DNS record: {}",
            format_cf_errors(&resp.errors)
        ));
    }

    Ok(())
}

/// 7. Sinkronisasi seluruh multi-port Ingress Rules ke Cloudflare Zero Trust
pub async fn sync_ingress_rules(
    api_token: &str,
    account_id: &str,
    tunnel_id: &str,
    services: &[ServiceItem],
) -> Result<(), String> {
    let client = build_client()?;
    let url = format!(
        "{}/accounts/{}/cfd_tunnel/{}/configurations",
        CF_API_BASE, account_id, tunnel_id
    );

    let mut ingress: Vec<Value> = services
        .iter()
        .filter(|s| s.enabled)
        .map(|s| {
            let proto = if s.protocol.is_empty() { "http" } else { &s.protocol };
            let host = if s.local_host.is_empty() { "127.0.0.1" } else { &s.local_host };
            json!({
                "hostname": s.full_hostname,
                "service": format!("{}://{}:{}", proto, host, s.local_port),
                "originRequest": {
                    "noTLSVerify": true
                }
            })
        })
        .collect();

    ingress.push(json!({ "service": "http_status:404" }));

    let resp: CfResponse<Value> = client
        .put(&url)
        .bearer_auth(api_token)
        .json(&json!({
            "config": {
                "ingress": ingress
            }
        }))
        .send()
        .await
        .map_err(|e| format!("Gagal update Ingress Rules: {}", e))?
        .json()
        .await
        .map_err(|e| format!("Gagal membaca respons update Ingress: {}", e))?;

    if !resp.success {
        return Err(format!(
            "Cloudflare menolak konfigurasi Ingress: {}",
            format_cf_errors(&resp.errors)
        ));
    }

    Ok(())
}
