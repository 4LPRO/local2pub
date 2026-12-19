import { useEffect, useState, useCallback, useMemo } from "react";
import { invoke, listen } from "./lib/tauriBridge";
import {
  AlertCircle,
  BookOpen,
  CircleSlash,
  Loader2,
  Network,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ScrollText,
  Search,
  Settings2,
  Square,
  Waypoints,
  X,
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
import { LogView } from "./components/LogView";
import { SettingsView } from "./components/SettingsView";
import { TokenTutorial } from "./components/TokenTutorial";

type ActiveTab = "routes" | "logs" | "tutorial" | "settings";
type StatusFilter = "all" | "active" | "inactive";

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: typeof Network;
}> = [
  { id: "routes", label: "Rute Service", icon: Network },
  { id: "logs", label: "Log Tunnel", icon: ScrollText },
  { id: "tutorial", label: "Panduan Token", icon: BookOpen },
  { id: "settings", label: "Pengaturan", icon: Settings2 },
];

const PAGE_TITLES: Record<ActiveTab, { title: string; subtitle: string }> = {
  routes: {
    title: "Rute Service",
    subtitle: "Kelola port lokal dan service Docker Compose yang diekspos ke publik.",
  },
  logs: {
    title: "Log Tunnel",
    subtitle: "Catatan aktivitas sidecar cloudflared dan sinkronisasi rute.",
  },
  tutorial: {
    title: "Panduan Token",
    subtitle: "Langkah singkat membuat API Token Cloudflare dengan izin minimal.",
  },
  settings: {
    title: "Pengaturan",
    subtitle: "Detail koneksi tunnel, perilaku aplikasi, dan pengelolaan token.",
  },
};

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>("routes");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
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
    setActiveTab("routes");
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
      await refreshHealth();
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
    setSnapshot((prev) => (prev ? { ...prev, state: nextState } : prev));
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
      setSnapshot((prev) => (prev ? { ...prev, state: nextState } : prev));
      await refreshHealth();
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
      setSnapshot((prev) => (prev ? { ...prev, state: nextState } : prev));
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
      setSnapshot((prev) => (prev ? { ...prev, state: nextState } : prev));
    } catch (err) {
      setBannerError(
        typeof err === "string" ? err : "Gagal menyimpan pengaturan."
      );
    }
  };

  const services = snapshot?.state.services ?? [];
  const activeCount = services.filter((s) => s.enabled).length;

  const filteredServices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return services.filter((svc) => {
      if (statusFilter === "active" && !svc.enabled) return false;
      if (statusFilter === "inactive" && svc.enabled) return false;
      if (!query) return true;
      return (
        svc.name.toLowerCase().includes(query) ||
        svc.full_hostname.toLowerCase().includes(query) ||
        String(svc.local_port).includes(query)
      );
    });
  }, [services, statusFilter, searchQuery]);

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas text-ink-secondary flex items-center justify-center gap-2.5 text-[14px]">
        <Loader2 className="w-4 h-4 animate-spin text-accent" />
        <span>Memuat local2pub...</span>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-canvas text-danger flex items-center justify-center p-6 text-[14px]">
        {bannerError ?? "Snapshot aplikasi tidak tersedia."}
      </div>
    );
  }

  const cf = snapshot.state.cloudflare;
  const hasExistingConnection =
    snapshot.has_token && Boolean(cf.account_id) && Boolean(cf.tunnel_id);
  const needsOnboarding = showResetSetup || !hasExistingConnection;

  // Onboarding / Token Setup View (no token yet or user replacing token)
  if (needsOnboarding) {
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col">
        <header className="h-16 px-6 border-b border-line bg-surface flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Waypoints className="w-5 h-5 text-accent" strokeWidth={2} />
            <span className="font-display font-semibold text-[16px] tracking-tight text-ink whitespace-nowrap">
              local2pub
            </span>
          </div>
          <span className="text-[12.5px] text-ink-muted whitespace-nowrap">
            Setup Awal
          </span>
        </header>

        <main className="flex-1">
          {bannerError && (
            <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6">
              <div className="flex items-start justify-between gap-3 p-3.5 rounded-lg bg-danger-soft text-[13px] text-danger">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{bannerError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBannerError(null)}
                  className="hover:opacity-75 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          <OnboardingSetup
            defaultTunnelName={
              cf.tunnel_name || `local2pub-${snapshot.state.device_name}`
            }
            canCancel={hasExistingConnection}
            onCancel={() => setShowResetSetup(false)}
            onCompleted={handleOnboardingCompleted}
          />
        </main>
      </div>
    );
  }

  const pageMeta = PAGE_TITLES[activeTab];

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col lg:flex-row">
      {/* Left Sidebar (Desktop) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:shrink-0 bg-surface border-r border-line sticky top-0 h-screen">
        {/* Brand Wordmark */}
        <div className="h-16 px-5 border-b border-line flex items-center gap-2.5">
          <Waypoints className="w-5 h-5 text-accent shrink-0" strokeWidth={2} />
          <span className="font-display font-semibold text-[16px] tracking-tight text-ink whitespace-nowrap">
            local2pub
          </span>
        </div>

        {/* Navigation */}
        <nav
          className="flex-1 px-3 py-4 space-y-1"
          aria-label="Navigasi utama"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-muted"
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                  {item.label}
                </span>
                {item.id === "routes" && services.length > 0 && (
                  <span className="text-[12px] tabular-nums opacity-75">
                    {services.length}
                  </span>
                )}
                {item.id === "logs" && logs.length > 0 && (
                  <span className="text-[12px] tabular-nums opacity-75">
                    {logs.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Tunnel Control */}
        <div className="p-4 border-t border-line space-y-3">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="text-ink-muted">Status Tunnel</span>
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                snapshot.tunnel_running ? "text-ok" : "text-ink-secondary"
              }`}
            >
              {snapshot.tunnel_running ? (
                <Radio className="w-3.5 h-3.5" />
              ) : (
                <CircleSlash className="w-3.5 h-3.5" />
              )}
              {snapshot.tunnel_running ? "Terhubung" : "Terputus"}
            </span>
          </div>

          <button
            type="button"
            disabled={tunnelBusy}
            onClick={handleToggleTunnel}
            className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer ${
              snapshot.tunnel_running
                ? "bg-danger-soft text-danger hover:bg-danger hover:text-white"
                : "bg-accent text-white hover:bg-accent-hover"
            }`}
          >
            {tunnelBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : snapshot.tunnel_running ? (
              <Square className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {snapshot.tunnel_running ? "Hentikan Tunnel" : "Nyalakan Tunnel"}
          </button>

          <p className="text-[11.5px] text-ink-muted truncate font-mono">
            {cf.tunnel_name}
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-line bg-surface sticky top-0 z-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Waypoints
              className="w-5 h-5 text-accent lg:hidden shrink-0"
              strokeWidth={2}
            />
            <span className="font-display font-semibold text-[15px] text-ink lg:hidden whitespace-nowrap">
              local2pub
            </span>
            <h1 className="hidden lg:block text-[17px] font-semibold tracking-tight text-ink whitespace-nowrap">
              {pageMeta.title}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mobile Tunnel Toggle */}
            <button
              type="button"
              disabled={tunnelBusy}
              onClick={handleToggleTunnel}
              className={`lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                snapshot.tunnel_running
                  ? "bg-danger-soft text-danger"
                  : "bg-surface-muted text-ink"
              }`}
            >
              {tunnelBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : snapshot.tunnel_running ? (
                <Square className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {snapshot.tunnel_running ? "Hentikan" : "Nyalakan"}
            </button>

            {activeTab === "routes" && (
              <>
                <button
                  type="button"
                  onClick={refreshHealth}
                  title="Cek ulang keterjangkauan port lokal"
                  aria-label="Cek ulang port"
                  className="p-2 rounded-lg text-ink-secondary hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Service
                </button>
              </>
            )}
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <nav
          className="lg:hidden px-4 py-2 border-b border-line bg-surface flex items-center gap-1 overflow-x-auto"
          aria-label="Navigasi seluler"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-5xl px-4 sm:px-8 py-6 sm:py-8 space-y-6">
          {/* Page Intro (subtle & airy) */}
          <div className="space-y-1">
            <h2 className="lg:hidden text-[20px] font-semibold tracking-tight text-ink">
              {pageMeta.title}
            </h2>
            <p className="text-[14px] text-ink-secondary">
              {pageMeta.subtitle}
            </p>
          </div>

          {bannerError && (
            <div className="flex items-start justify-between gap-3 px-4 py-3 rounded-lg bg-danger-soft text-[13px] text-danger">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{bannerError}</span>
              </div>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                aria-label="Tutup pesan error"
                className="hover:opacity-75 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === "routes" && (
            <div className="space-y-4">
              {/* Quiet Summary + Search + Filter Controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-[13px] text-ink-muted tabular-nums flex items-center gap-2 flex-wrap">
                  <span>{services.length} rute</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeCount} aktif</span>
                  <span aria-hidden="true">·</span>
                  <span>{cf.zones.length} domain</span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama, subdomain, port..."
                      className="w-full sm:w-56 pl-8.5 pr-3 py-1.5 bg-surface border border-line rounded-lg text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none transition-colors"
                    />
                  </div>

                  <div
                    className="inline-flex items-center gap-0.5 p-0.5 bg-surface-muted rounded-lg self-start"
                    role="tablist"
                    aria-label="Filter status rute"
                  >
                    {(
                      [
                        { id: "all", label: "Semua" },
                        { id: "active", label: "Aktif" },
                        { id: "inactive", label: "Off" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={statusFilter === opt.id}
                        onClick={() => setStatusFilter(opt.id)}
                        className={`px-3 py-1 rounded-md text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          statusFilter === opt.id
                            ? "bg-surface text-ink shadow-[0_1px_2px_rgba(23,32,48,0.06)]"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <ServiceList
                services={filteredServices}
                healthMap={healthMap}
                busyId={serviceBusyId}
                hasActiveFilter={
                  statusFilter !== "all" || searchQuery.trim().length > 0
                }
                onToggle={handleToggleService}
                onDelete={handleDeleteService}
                onAddFirst={() => setShowAddModal(true)}
                onClearFilter={() => {
                  setStatusFilter("all");
                  setSearchQuery("");
                }}
              />
            </div>
          )}

          {activeTab === "logs" && (
            <LogView logs={logs} onClearLogs={() => setLogs([])} />
          )}

          {activeTab === "tutorial" && <TokenTutorial variant="page" />}

          {activeTab === "settings" && (
            <SettingsView
              cloudflare={cf}
              deviceName={snapshot.state.device_name}
              settings={snapshot.state.settings}
              onUpdateSettings={handleUpdateSettings}
              onChangeToken={() => setShowResetSetup(true)}
              onOpenTutorial={() => setActiveTab("tutorial")}
            />
          )}
        </main>
      </div>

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
