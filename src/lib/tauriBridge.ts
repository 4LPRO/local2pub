import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as tauriOpen, type OpenDialogOptions } from "@tauri-apps/plugin-dialog";
import type {
  AddServiceInput,
  AppSettings,
  AppSnapshot,
  DetectedPort,
  PersistedState,
  ServiceHealth,
  ServiceItem,
} from "../types";

const STORAGE_STATE_KEY = "local2pub_state_v1";
const STORAGE_TOKEN_KEY = "local2pub_has_token_v1";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

type EventCallback<T> = (event: { event: string; payload: T }) => void;

const listeners = new Map<string, Set<EventCallback<unknown>>>();

function emitMockEvent<T>(eventName: string, payload: T): void {
  const handlers = listeners.get(eventName);
  if (!handlers) return;
  for (const handler of handlers) {
    handler({ event: eventName, payload });
  }
}

function nowTimestamp(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function emitLog(message: string): void {
  emitMockEvent("tunnel-log", {
    timestamp: nowTimestamp(),
    message,
  });
}

function createDefaultState(): PersistedState {
  const deviceName = "web-preview";
  return {
    version: 1,
    device_name: deviceName,
    cloudflare: {
      account_id: "",
      account_name: "",
      tunnel_id: "",
      tunnel_name: `local2pub-${deviceName}`,
      zones: [],
    },
    settings: {
      auto_start_on_boot: false,
      auto_connect_on_launch: true,
    },
    services: [],
  };
}

function loadMockState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed && typeof parsed === "object" && parsed.cloudflare && Array.isArray(parsed.services)) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read errors in restricted contexts
  }
  return createDefaultState();
}

function saveMockState(next: PersistedState): void {
  mockState = next;
  try {
    window.localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota/access errors
  }
}

function loadHasToken(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_TOKEN_KEY) === "true";
  } catch {
    return false;
  }
}

function saveHasToken(value: boolean): void {
  mockHasToken = value;
  try {
    window.localStorage.setItem(STORAGE_TOKEN_KEY, value ? "true" : "false");
  } catch {
    // Ignore storage access errors
  }
}

let mockState: PersistedState = loadMockState();
let mockHasToken: boolean = loadHasToken();
let mockTunnelRunning = false;

function cloneState(s: PersistedState): PersistedState {
  return JSON.parse(JSON.stringify(s)) as PersistedState;
}

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function handleMockInvoke<T>(
  cmd: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  switch (cmd) {
    case "get_app_snapshot": {
      const snapshot: AppSnapshot = {
        state: cloneState(mockState),
        tunnel_running: mockTunnelRunning,
        has_token: mockHasToken,
      };
      return snapshot as T;
    }

    case "setup_cloudflare": {
      const apiToken = typeof args.apiToken === "string" ? args.apiToken.trim() : "";
      if (!apiToken) {
        throw "Cloudflare API Token tidak boleh kosong.";
      }
      const customName =
        typeof args.customTunnelName === "string" && args.customTunnelName.trim()
          ? args.customTunnelName.trim()
          : mockState.cloudflare.tunnel_name || `local2pub-${mockState.device_name}`;

      saveHasToken(true);
      const next: PersistedState = {
        ...cloneState(mockState),
        cloudflare: {
          account_id: "cf_acc_preview",
          account_name: "Web Preview Account",
          tunnel_id: "tunnel-preview-0001",
          tunnel_name: customName,
          zones: [
            { zone_id: "zone_example_com", domain: "example.com" },
            { zone_id: "zone_dev_local_id", domain: "dev-local.id" },
          ],
        },
      };
      saveMockState(next);
      emitLog(
        `[preview] Cloudflare tunnel "${customName}" siap (mode simulasi browser).`
      );
      return cloneState(next) as T;
    }

    case "detect_docker_ports": {
      const composePath =
        typeof args.composePath === "string" ? args.composePath.trim() : "";
      if (!composePath) {
        throw "Masukkan atau pilih folder proyek Docker Compose terlebih dahulu.";
      }
      const detected: DetectedPort[] = [
        { service_name: "web", host_port: 3000, container_port: 3000 },
        { service_name: "api", host_port: 8080, container_port: 8080 },
        { service_name: "postgres", host_port: 5432, container_port: 5432 },
      ];
      return detected as T;
    }

    case "add_service": {
      const input = args.input as AddServiceInput | undefined;
      if (!input || !input.local_port || input.local_port <= 0 || input.local_port > 65535) {
        throw "Port lokal tidak valid.";
      }
      const subClean = (input.subdomain || "").trim().replace(/\.+$/, "").toLowerCase();
      if (!subClean) {
        throw "Subdomain tidak boleh kosong.";
      }
      const zone = mockState.cloudflare.zones.find((z) => z.zone_id === input.zone_id);
      if (!zone) {
        throw "Domain (Zone) yang dipilih tidak ditemukan.";
      }

      const fullHostname =
        subClean === "@" || subClean === zone.domain
          ? zone.domain
          : subClean.endsWith(`.${zone.domain}`)
            ? subClean
            : `${subClean}.${zone.domain}`;

      const newService: ServiceItem = {
        id: generateId("svc"),
        name: input.name?.trim() || `Port ${input.local_port}`,
        source_type: input.source_type,
        protocol: input.protocol || "http",
        local_host:
          input.source_type === "docker_compose"
            ? input.name?.trim().toLowerCase().replace(/\s+/g, "-") || "service"
            : input.local_host?.trim() || "127.0.0.1",
        local_port: input.local_port,
        compose_path: input.compose_path ?? null,
        zone_id: input.zone_id,
        subdomain: subClean,
        full_hostname: fullHostname,
        dns_record_id: generateId("dns"),
        enabled: true,
        sync_error: null,
      };

      const next: PersistedState = {
        ...cloneState(mockState),
        services: [...mockState.services, newService],
      };
      saveMockState(next);
      emitLog(
        `[preview] CNAME & ingress ditambahkan: https://${fullHostname} -> ${newService.protocol}://${newService.local_host}:${newService.local_port}`
      );
      return cloneState(next) as T;
    }

    case "toggle_service": {
      const serviceId = typeof args.serviceId === "string" ? args.serviceId : "";
      const enabled = Boolean(args.enabled);
      const exists = mockState.services.some((s) => s.id === serviceId);
      if (!exists) {
        throw "Service tidak ditemukan.";
      }
      const next: PersistedState = {
        ...cloneState(mockState),
        services: mockState.services.map((s) =>
          s.id === serviceId ? { ...s, enabled, sync_error: null } : s
        ),
      };
      saveMockState(next);
      const updated = next.services.find((s) => s.id === serviceId);
      if (updated) {
        emitLog(
          `[preview] Rute ${updated.full_hostname} ${enabled ? "diaktifkan" : "dinonaktifkan"}.`
        );
      }
      return cloneState(next) as T;
    }

    case "delete_service": {
      const serviceId = typeof args.serviceId === "string" ? args.serviceId : "";
      const target = mockState.services.find((s) => s.id === serviceId);
      if (!target) {
        throw "Service tidak ditemukan.";
      }
      const next: PersistedState = {
        ...cloneState(mockState),
        services: mockState.services.filter((s) => s.id !== serviceId),
      };
      saveMockState(next);
      emitLog(`[preview] Rute & DNS CNAME dihapus: ${target.full_hostname}`);
      return cloneState(next) as T;
    }

    case "start_tunnel": {
      mockTunnelRunning = true;
      emitMockEvent("tunnel-status", { running: true });
      emitLog(
        `[preview] cloudflared tunnel "${mockState.cloudflare.tunnel_name}" started (simulasi browser).`
      );
      emitLog(
        `[preview] Registered ${mockState.services.filter((s) => s.enabled).length} active ingress route(s).`
      );
      return undefined as T;
    }

    case "stop_tunnel": {
      mockTunnelRunning = false;
      emitMockEvent("tunnel-status", { running: false });
      emitLog("[preview] cloudflared sidecar dihentikan.");
      return undefined as T;
    }

    case "check_services_health": {
      const health: ServiceHealth[] = mockState.services.map((s) => ({
        service_id: s.id,
        port_reachable: mockTunnelRunning && s.enabled,
      }));
      return health as T;
    }

    case "update_settings": {
      const settings = args.settings as AppSettings | undefined;
      if (!settings) {
        throw "Pengaturan tidak valid.";
      }
      const next: PersistedState = {
        ...cloneState(mockState),
        settings: { ...settings },
      };
      saveMockState(next);
      emitLog("[preview] Pengaturan aplikasi diperbarui.");
      return cloneState(next) as T;
    }

    default:
      throw `Command "${cmd}" tidak didukung di mode preview browser.`;
  }
}

export async function invoke<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (isTauriRuntime()) {
    return tauriInvoke<T>(cmd, args);
  }
  return handleMockInvoke<T>(cmd, args);
}

export async function listen<T>(
  eventName: string,
  handler: EventCallback<T>
): Promise<UnlistenFn> {
  if (isTauriRuntime()) {
    return tauriListen<T>(eventName, handler);
  }
  const set = listeners.get(eventName) ?? new Set<EventCallback<unknown>>();
  const wrapped = handler as EventCallback<unknown>;
  set.add(wrapped);
  listeners.set(eventName, set);

  return () => {
    const current = listeners.get(eventName);
    if (current) {
      current.delete(wrapped);
    }
  };
}

export async function openDialog(
  options?: OpenDialogOptions
): Promise<string | string[] | null> {
  if (isTauriRuntime()) {
    return tauriOpen(options);
  }
  return "/workspace/demo-compose-app";
}
