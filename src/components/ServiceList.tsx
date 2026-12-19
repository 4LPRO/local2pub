import {
  Container,
  Globe,
  Server,
  Trash2,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import type { ServiceItem } from "../types";

interface ServiceListProps {
  services: ServiceItem[];
  healthMap: Record<string, boolean>;
  busyId: string | null;
  onToggle: (serviceId: string, enabled: boolean) => void;
  onDelete: (serviceId: string) => void;
}

export function ServiceList({
  services,
  healthMap,
  busyId,
  onToggle,
  onDelete,
}: ServiceListProps) {
  if (services.length === 0) {
    return (
      <div className="bg-slate-900/70 border border-dashed border-slate-800 rounded-xl p-10 text-center">
        <Server className="w-8 h-8 text-slate-600 mx-auto mb-2.5" />
        <h3 className="text-sm font-medium text-slate-300">
          Belum ada port atau Docker service yang diekspos
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Klik <span className="text-slate-300 font-medium">+ Add Service</span> untuk
          membuat DNS CNAME &amp; Ingress Cloudflare secara otomatis.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {services.map((svc) => {
        const isBusy = busyId === svc.id;
        const portReachable = healthMap[svc.id] ?? false;
        const publicUrl = `https://${svc.full_hostname}`;

        return (
          <div
            key={svc.id}
            className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {svc.source_type === "docker_compose" ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    <Container className="w-3 h-3" />
                    Docker Compose
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                    <Server className="w-3 h-3" />
                    Local Port
                  </span>
                )}

                <span className="font-semibold text-sm text-slate-100 truncate">
                  {svc.name}
                </span>

                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full ${
                    portReachable
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                  title="Status TCP health-check port lokal"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      portReachable ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  {portReachable ? "Port Online" : "Port Offline"}
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-400 flex-wrap">
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-orange-400 hover:text-orange-300 font-mono"
                >
                  <Globe className="w-3.5 h-3.5" />
                  {svc.full_hostname}
                  <ExternalLink className="w-3 h-3" />
                </a>
                <span>&rarr;</span>
                <span className="font-mono text-slate-300">
                  {svc.protocol}://{svc.local_host}:{svc.local_port}
                </span>
              </div>

              {svc.compose_path && (
                <p className="text-[11px] text-slate-500 font-mono truncate">
                  {svc.compose_path}
                </p>
              )}

              {svc.sync_error && (
                <div className="flex items-center gap-1.5 text-xs text-red-300 pt-0.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  <span>{svc.sync_error}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={svc.enabled}
                  disabled={isBusy}
                  onChange={(e) => onToggle(svc.id, e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:bg-emerald-500 relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                <span className="text-xs text-slate-300 w-11">
                  {svc.enabled ? "Aktif" : "Off"}
                </span>
              </label>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => onDelete(svc.id)}
                title="Hapus rute & DNS CNAME di Cloudflare"
                className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
