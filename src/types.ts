export interface ZoneInfo {
  zone_id: string;
  domain: string;
}

export interface CloudflareMeta {
  account_id: string;
  account_name: string;
  tunnel_id: string;
  tunnel_name: string;
  zones: ZoneInfo[];
}

export interface AppSettings {
  auto_start_on_boot: boolean;
  auto_connect_on_launch: boolean;
}

export interface ServiceItem {
  id: string;
  name: string;
  source_type: "local_port" | "docker_compose" | string;
  protocol: "http" | "https" | string;
  local_host: string;
  local_port: number;
  compose_path: string | null;
  zone_id: string;
  subdomain: string;
  full_hostname: string;
  dns_record_id: string | null;
  enabled: boolean;
  sync_error: string | null;
}

export interface PersistedState {
  version: number;
  device_name: string;
  cloudflare: CloudflareMeta;
  settings: AppSettings;
  services: ServiceItem[];
}

export interface AppSnapshot {
  state: PersistedState;
  tunnel_running: boolean;
  has_token: boolean;
}

export interface ServiceHealth {
  service_id: string;
  port_reachable: boolean;
}

export interface DetectedPort {
  service_name: string;
  host_port: number;
  container_port: number;
}

export interface AddServiceInput {
  name: string;
  source_type: "local_port" | "docker_compose";
  protocol?: "http" | "https";
  local_host?: string;
  local_port: number;
  compose_path?: string | null;
  zone_id: string;
  subdomain: string;
}

export interface TunnelLogPayload {
  timestamp: string;
  message: string;
}

export interface TunnelStatusPayload {
  running: boolean;
}

export interface ScannedProject {
  name: string;
  compose_path: string;
  ports: DetectedPort[];
  db_ports: number[];
}
