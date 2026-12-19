import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Container,
  Copy,
  ExternalLink,
  Laptop,
  Plus,
  Trash2,
  WifiOff,
} from "lucide-react";
import type { ServiceItem } from "../types";

interface ServiceListProps {
  services: ServiceItem[];
  healthMap: Record<string, boolean>;
  busyId: string | null;
  hasActiveFilter: boolean;
  onToggle: (serviceId: string, enabled: boolean) => void;
  onDelete: (serviceId: string) => void;
  onAddFirst: () => void;
  onClearFilter: () => void;
}

export function ServiceList({
  services,
  healthMap,
  busyId,
  hasActiveFilter,
  onToggle,
  onDelete,
  onAddFirst,
  onClearFilter,
}: ServiceListProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleCopyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      // Ignore clipboard failures in restricted preview contexts
    }
  };

  if (services.length === 0) {
    return (
      <div className="bg-surface border border-line rounded-xl px-6 py-14 text-center">
        <div className="w-11 h-11 rounded-xl bg-surface-muted text-ink-muted flex items-center justify-center mx-auto mb-3.5">
          <Laptop className="w-5 h-5" />
        </div>
        <h3 className="text-[15px] font-semibold text-ink">
          {hasActiveFilter
            ? "Tidak ada rute yang cocok"
            : "Belum ada rute service"}
        </h3>
        <p className="text-[13.5px] text-ink-muted mt-1 max-w-sm mx-auto leading-relaxed">
          {hasActiveFilter
            ? "Coba ubah kata kunci pencarian atau pilih filter lain."
            : "Tambahkan port lokal atau proyek Docker Compose untuk membuat DNS CNAME dan ingress Cloudflare secara otomatis."}
        </p>
        <div className="mt-5">
          {hasActiveFilter ? (
            <button
              type="button"
              onClick={onClearFilter}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface-muted hover:bg-line text-[13px] font-medium text-ink transition-colors cursor-pointer"
            >
              Reset filter
            </button>
          ) : (
            <button
              type="button"
              onClick={onAddFirst}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-[13px] font-medium transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tambah Service Pertama
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface border border-line rounded-xl overflow-hidden divide-y divide-line">
      {services.map((svc) => {
        const isBusy = busyId === svc.id;
        const portReachable = healthMap[svc.id] ?? false;
        const publicUrl = `https://${svc.full_hostname}`;
        const isConfirming = confirmDeleteId === svc.id;

        return (
          <div
            key={svc.id}
            className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-canvas/50 transition-colors"
          >
            {/* Left: Identity + URL mapping */}
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-surface-muted text-ink-secondary flex items-center justify-center shrink-0 mt-0.5">
                {svc.source_type === "docker_compose" ? (
                  <Container className="w-4 h-4" />
                ) : (
                  <Laptop className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[14.5px] text-ink truncate">
                    {svc.name}
                  </span>
                  <span className="text-[12px] text-ink-muted" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[12.5px] text-ink-muted whitespace-nowrap">
                    {svc.source_type === "docker_compose"
                      ? "Docker Compose"
                      : "Local Port"}
                  </span>
                  <span className="text-[12px] text-ink-muted" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[12px] font-medium whitespace-nowrap ${
                      portReachable ? "text-ok" : "text-ink-muted"
                    }`}
                    title="Status keterjangkauan port lokal"
                  >
                    {portReachable ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5" />
                    )}
                    {portReachable ? "Terjangkau" : "Offline"}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-[13px] flex-wrap">
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-accent hover:text-accent-hover transition-colors"
                  >
                    {svc.full_hostname}
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(svc.id, publicUrl)}
                    title="Salin URL publik"
                    className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                  >
                    {copiedId === svc.id ? (
                      <Check className="w-3.5 h-3.5 text-ok" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <span className="text-ink-muted" aria-hidden="true">
                    →
                  </span>
                  <span className="font-mono text-ink-secondary tabular-nums">
                    {svc.protocol}://{svc.local_host}:{svc.local_port}
                  </span>
                </div>

                {svc.compose_path && (
                  <p className="text-[12px] text-ink-muted font-mono truncate">
                    {svc.compose_path}
                  </p>
                )}

                {svc.sync_error && (
                  <div className="flex items-center gap-1.5 text-[12.5px] text-danger pt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{svc.sync_error}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Toggle + Inline Delete Confirm */}
            <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
              {isConfirming ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onDelete(svc.id);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-danger-soft text-danger hover:bg-danger hover:text-white text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-ink-secondary hover:bg-surface-muted transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <>
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <span className="text-[12.5px] font-medium text-ink-secondary w-11 text-right">
                      {svc.enabled ? "Aktif" : "Off"}
                    </span>
                    <input
                      type="checkbox"
                      checked={svc.enabled}
                      disabled={isBusy}
                      onChange={(e) => onToggle(svc.id, e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-line-strong rounded-full peer peer-checked:bg-accent relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:shadow-xs after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 peer-disabled:opacity-50" />
                  </label>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmDeleteId(svc.id)}
                    title="Hapus rute & DNS CNAME di Cloudflare"
                    aria-label={`Hapus ${svc.name}`}
                    className="p-2 rounded-lg text-ink-muted hover:text-danger hover:bg-danger-soft disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
