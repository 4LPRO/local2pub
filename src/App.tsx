import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Play,
  Square,
  Plus,
  RefreshCw,
  Shield,
  Loader2,
  AlertCircle,
} from "lucide-react";
import type {
  AddServiceInput,
  AppSettings,
  AppSnapshot,
  PersistedState,
  ServiceHealth,
  TunnelLogPayload,
  TunnelStatusPayload,
} from "./types";
import { OnboardingSetup } from "./components/OnboardingSetup";
import { ServiceList } from "./components/ServiceList";
import { AddServiceModal } from "./components/AddServiceModal";
import { LogDrawer } from "./components/LogDrawer";

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [serviceBusyId, setServiceBusyId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showResetSetup, setShowResetSetup] = useState(false);
  const [healthMap, setHealthMap] = useState<Record<string, boolean>>({});
  const [logs, setLogs] = useState<TunnelLogPayload[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const refreshHealth = useCallback(async () => {
    try {
      const items = await invoke<ServiceHealth[]>("check_services_health");
      const next: Record<string, boolean> = {};
      for (const item of items) {
        next[item.service_id] = item.port_reachable;
      }
      setHealthMap(next);
    } catch {
      // Abaikan kegagalan health-check sementara
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const snap = await invoke<AppSnapshot>("get_app_snapshot");
        if (!active) return;
        setSnapshot(snap);
        await refreshHealth();
      } catch (err) {
        if (!active) return;
        setBannerError(
          typeof err === "string" ? err : "Gagal memuat status aplikasi."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    init();

    const unlistenLog = listen<TunnelLogPayload>("tunnel-log", (event) => {
      if (!active) return;
      setLogs((prev) => [...prev.slice(-299), event.payload]);
    });

    const unlistenStatus = listen<TunnelStatusPayload>(
      "tunnel-status",
      (event) => {
        if (!active) return;
        setSnapshot((prev) =>
          prev ? { ...prev, tunnel_running: event.payload.running } : prev
        );
      }
    );

    const interval = window.setInterval(refreshHealth, 6000);

    return () => {
      active = false;
      window.clearInterval(interval);
      unlistenLog.then((fn) => fn());
      unlistenStatus.then((fn) => fn());
    };
  }, [refreshHealth]);

  const handleOnboardingCompleted = (nextState: PersistedState) => {
    setShowResetSetup(false);
    setBannerError(null);
    setSnapshot((prev) => ({
      state: nextState,
      tunnel_running: prev?.tunnel_running ?? false,
      has_token: true,
    }));
  };

  const handleToggleTunnel = async () => {
    if (!snapshot) return;
    setBannerError(null);
    setTunnelBusy(true);
    try {
      if (snapshot.tunnel_running) {
        await invoke("stop_tunnel");
      } else {
        await invoke("start_tunnel");
      }
    } catch (err) {
      setBannerError(
        typeof err === "string" ? err : "Gagal mengubah status tunnel."
      );
    } finally {
      setTunnelBusy(false);
    }
  };

  const handleAddService = async (input: AddServiceInput) => {
    setBannerError(null);
    const nextState = await invoke<PersistedState>("add_service", { input });
    setSnapshot((prev) =>
      prev ? { ...prev, state: nextState } : prev
    );
    await refreshHealth();
  };

  const handleToggleService = async (serviceId: string, enabled: boolean) => {
    setBannerError(null);
    setServiceBusyId(serviceId);
    try {
      const nextState = await invoke<PersistedState>("toggle_service", {
        serviceId,
        enabled,
      });
      setSnapshot((prev) =>
        prev ? { ...prev, state: nextState } : prev
      );
    } catch (err) {
      setBannerError(
        typeof err === "string" ? err : "Gagal memperbarui rute service."
      );
    } finally {
      setServiceBusyId(null);
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    setBannerError(null);
    setServiceBusyId(serviceId);
    try {
      const nextState = await invoke<PersistedState>("delete_service", {
        serviceId,
      });
      setSnapshot((prev) =>
        prev ? { ...prev, state: nextState } : prev
      );
    } catch (err) {
      setBannerError(
        typeof err === "string" ? err : "Gagal menghapus rute & DNS."
      );
    } finally {
      setServiceBusyId(null);
    }
  };

  const handleUpdateSettings = async (settings: AppSettings) => {
    setBannerError(null);
    try {
      const nextState = await invoke<PersistedState>("update_settings", {
        settings,
      });
      setSnapshot((prev) =>
        prev ? { ...prev, state: nextState } : prev
      );
    } catch (err) {
      setBannerError(
        typeof err === "string" ? err : "Gagal menyimpan pengaturan."
      );
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center gap-2.5">
        <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
        <span className="text-sm">Memuat local2pub...</span>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-slate-950 text-red-300 flex items-center justify-center p-6 text-sm">
        {bannerError ?? "Snapshot aplikasi tidak tersedia."}
      </div>
    );
  }

  const cf = snapshot.state.cloudflare;
  const needsOnboarding =
    showResetSetup || !snapshot.has_token || !cf.account_id || !cf.tunnel_id;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800/90 bg-slate-900/70 backdrop-blur-xs sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base tracking-tight">
                  local2pub
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full font-medium ${
                    snapshot.tunnel_running
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                      : "bg-slate-800 text-slate-400 border border-slate-700"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      snapshot.tunnel_running
                        ? "bg-emerald-400 animate-pulse"
                        : "bg-slate-500"
                    }`}
                  />
                  {snapshot.tunnel_running ? "Tunnel Connected" : "Disconnected"}
                </span>
              </div>
              {!needsOnboarding && (
                <p className="text-[11px] text-slate-400 truncate font-mono">
                  {cf.account_name} &middot; {cf.tunnel_name} ({cf.zones.length}{" "}
                  domain)
                </p>
              )}
            </div>
          </div>

          {!needsOnboarding && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={refreshHealth}
                title="Cek ulang port lokal"
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={tunnelBusy}
                onClick={handleToggleTunnel}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                  snapshot.tunnel_running
                    ? "bg-rose-600/90 hover:bg-rose-500 text-white"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white"
                }`}
              >
                {tunnelBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : snapshot.tunnel_running ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {snapshot.tunnel_running ? "Stop Tunnel" : "Start Tunnel"}
              </button>

              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Service
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-5">
        {bannerError && (
          <div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="text-red-300 hover:text-white cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {needsOnboarding ? (
          <OnboardingSetup
            defaultTunnelName={cf.tunnel_name || `local2pub-${snapshot.state.device_name}`}
            onCompleted={handleOnboardingCompleted}
          />
        ) : (
          <>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-200">
                  Rute Multi-Port &amp; Docker Services
                </h2>
                <p className="text-xs text-slate-500">
                  Perubahan toggle &amp; penambahan langsung menyinkronkan DNS
                  CNAME dan Ingress Rules ke Cloudflare.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowResetSetup(true)}
                className="text-xs text-slate-400 hover:text-orange-400 underline underline-offset-4 cursor-pointer"
              >
                Ganti API Token
              </button>
            </div>

            <ServiceList
              services={snapshot.state.services}
              healthMap={healthMap}
              busyId={serviceBusyId}
              onToggle={handleToggleService}
              onDelete={handleDeleteService}
            />

            <LogDrawer
              logs={logs}
              settings={snapshot.state.settings}
              onClearLogs={() => setLogs([])}
              onUpdateSettings={handleUpdateSettings}
            />
          </>
        )}
      </main>

      {showAddModal && (
        <AddServiceModal
          zones={cf.zones}
          onClose={() => setShowAddModal(false)}
          onSubmit={handleAddService}
        />
      )}
    </div>
  );
}

export default App;
