import { useState } from "react";
import { invoke, openDialog } from "../lib/tauriBridge";
import {
  AlertCircle,
  CheckSquare,
  FolderOpen,
  Loader2,
  Search,
  Square,
  X,
} from "lucide-react";
import type { AddServiceInput, DetectedPort, ZoneInfo } from "../types";

interface ScannedServiceForm {
  key: string;
  enabled: boolean;
  serviceName: string;
  containerPort: number;
  name: string;
  protocol: "http" | "https";
  localPort: string;
  zoneId: string;
  subdomain: string;
}

interface AddServiceModalProps {
  zones: ZoneInfo[];
  onClose: () => void;
  onSubmit: (input: AddServiceInput) => Promise<void>;
}

const DB_PORTS = [5432, 3306, 6379, 27017];

function slugifySubdomain(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function AddServiceModal({
  zones,
  onClose,
  onSubmit,
}: AddServiceModalProps) {
  const defaultZoneId = zones[0]?.zone_id ?? "";
  const localHost = "127.0.0.1";

  const [sourceType, setSourceType] = useState<"local_port" | "docker_compose">(
    "local_port"
  );

  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<"http" | "https">("http");
  const [localPort, setLocalPort] = useState("3000");
  const [zoneId, setZoneId] = useState(defaultZoneId);
  const [subdomain, setSubdomain] = useState("");

  const [composePath, setComposePath] = useState("");
  const [detecting, setDetecting] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [serviceForms, setServiceForms] = useState<ScannedServiceForm[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getDomainByZone = (zId: string) =>
    zones.find((z) => z.zone_id === zId)?.domain ?? "domain.com";

  const buildPreviewHost = (sub: string, zId: string) => {
    const dom = getDomainByZone(zId);
    const clean = sub.trim().toLowerCase();
    if (!clean || clean === "@") return dom;
    if (clean.endsWith(`.${dom}`)) return clean;
    return `${clean}.${dom}`;
  };

  const handlePickFolder = async () => {
    setError(null);
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "Pilih Folder Proyek Docker Compose",
      });
      if (typeof selected === "string" && selected.trim()) {
        setComposePath(selected);
        await handleDetectPorts(selected);
      }
    } catch (err) {
      setError(typeof err === "string" ? err : "Gagal membuka dialog folder.");
    }
  };

  const handleDetectPorts = async (targetPath?: string) => {
    const pathToScan = (targetPath ?? composePath).trim();
    if (!pathToScan) {
      setError(
        "Masukkan atau pilih folder proyek Docker Compose terlebih dahulu."
      );
      return;
    }

    setDetecting(true);
    setError(null);
    try {
      const ports = await invoke<DetectedPort[]>("detect_docker_ports", {
        composePath: pathToScan,
      });

      setHasScanned(true);
      const usedSubs = new Set<string>();
      const svcCountMap = new Map<string, number>();
      for (const p of ports) {
        svcCountMap.set(
          p.service_name,
          (svcCountMap.get(p.service_name) ?? 0) + 1
        );
      }

      const forms: ScannedServiceForm[] = ports.map((p, idx) => {
        const hasMultiplePortsForSameSvc =
          (svcCountMap.get(p.service_name) ?? 0) > 1;
        const defaultName = hasMultiplePortsForSameSvc
          ? `${p.service_name} (${p.host_port})`
          : p.service_name;

        const rawSub = hasMultiplePortsForSameSvc
          ? `${p.service_name}-${p.host_port}`
          : p.service_name;
        const baseSub = slugifySubdomain(rawSub) || `svc-${p.host_port}`;
        let uniqueSub = baseSub;
        let counter = 2;
        while (usedSubs.has(uniqueSub)) {
          uniqueSub = `${baseSub}-${counter++}`;
        }
        usedSubs.add(uniqueSub);

        const isDbPort = DB_PORTS.includes(p.host_port);

        return {
          key: `${p.service_name}-${p.host_port}-${idx}`,
          enabled: !isDbPort,
          serviceName: p.service_name,
          containerPort: p.container_port,
          name: defaultName,
          protocol: "http",
          localPort: String(p.host_port),
          zoneId: defaultZoneId,
          subdomain: uniqueSub,
        };
      });

      setServiceForms(forms);

      if (forms.length === 0) {
        setError(
          "Tidak ada mapping port yang ditemukan di file Docker Compose tersebut."
        );
      }
    } catch (err) {
      setError(
        typeof err === "string" ? err : "Gagal mendeteksi port Compose."
      );
    } finally {
      setDetecting(false);
    }
  };

  const updateFormItem = (
    index: number,
    patch: Partial<ScannedServiceForm>
  ) => {
    setServiceForms((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  };

  const toggleAllForms = (enableAll: boolean) => {
    setServiceForms((prev) =>
      prev.map((item) => ({ ...item, enabled: enableAll }))
    );
  };

  const activeComposeForms = serviceForms.filter((f) => f.enabled);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (sourceType === "local_port") {
      const portNum = Number(localPort);
      if (!Number.isInteger(portNum) || portNum <= 0 || portNum > 65535) {
        setError("Port lokal harus berada di rentang 1–65535.");
        return;
      }
      if (!zoneId) {
        setError("Pilih domain (Zone) Cloudflare terlebih dahulu.");
        return;
      }
      if (!subdomain.trim()) {
        setError("Masukkan subdomain (contoh: app, api, atau @).");
        return;
      }

      setSubmitting(true);
      try {
        await onSubmit({
          name: name.trim() || `Port ${portNum}`,
          source_type: "local_port",
          protocol,
          local_host: localHost,
          local_port: portNum,
          compose_path: null,
          zone_id: zoneId,
          subdomain: subdomain.trim(),
        });
        onClose();
      } catch (err) {
        setError(
          typeof err === "string" ? err : "Gagal menambahkan service."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!composePath.trim()) {
      setError("Pilih folder proyek Docker Compose terlebih dahulu.");
      return;
    }
    if (serviceForms.length === 0) {
      setError(
        "Klik Scan terlebih dahulu untuk memuat daftar service dari Docker Compose."
      );
      return;
    }
    if (activeComposeForms.length === 0) {
      setError("Pilih minimal 1 service untuk diaktifkan dan di-expose.");
      return;
    }

    const seenHostnames = new Set<string>();
    for (const item of activeComposeForms) {
      const pNum = Number(item.localPort);
      if (!Number.isInteger(pNum) || pNum <= 0 || pNum > 65535) {
        setError(
          `Port tidak valid pada service "${item.name || item.serviceName}".`
        );
        return;
      }
      if (!item.zoneId) {
        setError(
          `Pilih domain Cloudflare untuk service "${item.name || item.serviceName}".`
        );
        return;
      }
      if (!item.subdomain.trim()) {
        setError(
          `Subdomain wajib diisi pada service "${item.name || item.serviceName}".`
        );
        return;
      }
      const fullHost = buildPreviewHost(item.subdomain, item.zoneId);
      if (seenHostnames.has(fullHost)) {
        setError(
          `Hostname duplikat terdeteksi: ${fullHost}. Gunakan subdomain berbeda tiap port.`
        );
        return;
      }
      seenHostnames.add(fullHost);
    }

    setSubmitting(true);
    const failures: string[] = [];
    const succeededKeys = new Set<string>();

    try {
      for (const item of activeComposeForms) {
        const pNum = Number(item.localPort);
        try {
          await onSubmit({
            name: item.name.trim() || `${item.serviceName} (${pNum})`,
            source_type: "docker_compose",
            protocol: item.protocol,
            local_host: localHost,
            local_port: pNum,
            compose_path: composePath.trim(),
            zone_id: item.zoneId,
            subdomain: item.subdomain.trim(),
          });
          succeededKeys.add(item.key);
        } catch (err) {
          failures.push(
            `${item.name || item.serviceName} (${
              typeof err === "string" ? err : "gagal membuat rute"
            })`
          );
        }
      }

      if (failures.length > 0) {
        setServiceForms((prev) =>
          prev.filter((f) => !succeededKeys.has(f.key))
        );
        setError(
          `Berhasil ${succeededKeys.size}, gagal ${failures.length}: ${failures.join("; ")}`
        );
        return;
      }

      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-service-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] bg-surface border border-line rounded-xl shadow-[0_20px_50px_rgba(23,32,48,0.14)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line shrink-0">
          <div>
            <h3
              id="add-service-title"
              className="text-[16px] font-semibold text-ink"
            >
              Tambah Rute Service
            </h3>
            <p className="text-[12.5px] text-ink-muted mt-0.5">
              Buat DNS CNAME dan aturan ingress secara otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
        >
          {/* Segmented source control */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-surface-muted rounded-lg">
            <button
              type="button"
              onClick={() => {
                setSourceType("local_port");
                setError(null);
              }}
              className={`py-2 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
                sourceType === "local_port"
                  ? "bg-surface text-ink shadow-[0_1px_2px_rgba(23,32,48,0.06)]"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Local Port
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceType("docker_compose");
                setError(null);
              }}
              className={`py-2 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
                sourceType === "docker_compose"
                  ? "bg-surface text-ink shadow-[0_1px_2px_rgba(23,32,48,0.06)]"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Docker Compose
            </button>
          </div>

          {sourceType === "local_port" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-medium text-ink mb-1.5">
                    Nama Service
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Frontend Vite"
                    className="w-full px-3.5 py-2 bg-canvas border border-line rounded-lg text-[14px] text-ink placeholder:text-ink-muted focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[13px] font-medium text-ink mb-1.5">
                      Protokol
                    </label>
                    <select
                      value={protocol}
                      onChange={(e) =>
                        setProtocol(e.target.value as "http" | "https")
                      }
                      className="w-full px-2.5 py-2 bg-canvas border border-line rounded-lg text-[14px] text-ink focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                    >
                      <option value="http">http</option>
                      <option value="https">https</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[13px] font-medium text-ink mb-1.5">
                      Port Lokal
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={localPort}
                      onChange={(e) => setLocalPort(e.target.value)}
                      className="w-full px-3.5 py-2 bg-canvas border border-line rounded-lg text-[14px] text-ink font-mono tabular-nums focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-medium text-ink mb-1.5">
                    Domain Cloudflare
                  </label>
                  <select
                    value={zoneId}
                    onChange={(e) => setZoneId(e.target.value)}
                    className="w-full px-3 py-2 bg-canvas border border-line rounded-lg text-[14px] text-ink focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                  >
                    {zones.map((z) => (
                      <option key={z.zone_id} value={z.zone_id}>
                        {z.domain}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-ink mb-1.5">
                    Subdomain
                  </label>
                  <input
                    type="text"
                    value={subdomain}
                    onChange={(e) => setSubdomain(e.target.value)}
                    placeholder="app"
                    className="w-full px-3.5 py-2 bg-canvas border border-line rounded-lg text-[14px] text-ink font-mono placeholder:text-ink-muted focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                  />
                </div>
              </div>

              <div className="px-4 py-3 rounded-lg bg-surface-muted text-[13px] text-ink-secondary font-mono truncate">
                <span className="font-sans text-ink-muted mr-2">Rute:</span>
                <span className="text-accent font-medium">
                  https://{buildPreviewHost(subdomain, zoneId)}
                </span>
                <span className="text-ink-muted mx-2">→</span>
                <span className="text-ink tabular-nums">
                  {protocol}://{localHost}:{localPort || "?"}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="block text-[13px] font-medium text-ink">
                  1. Pilih Folder Proyek Docker Compose
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={composePath}
                    onChange={(e) => setComposePath(e.target.value)}
                    placeholder="/home/user/projects/my-compose-app"
                    className="flex-1 px-3.5 py-2 bg-canvas border border-line rounded-lg text-[13px] text-ink font-mono placeholder:text-ink-muted focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                  />
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handlePickFolder}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface border border-line hover:border-line-strong text-[13px] font-medium text-ink transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FolderOpen className="w-4 h-4 text-ink-secondary" />
                      Pilih
                    </button>
                    <button
                      type="button"
                      disabled={detecting || !composePath.trim()}
                      onClick={() => handleDetectPorts()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-[13px] font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {detecting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                      Scan
                    </button>
                  </div>
                </div>
              </div>

              {serviceForms.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-ink tabular-nums">
                      2. Pilih Service ({activeComposeForms.length}/
                      {serviceForms.length} aktif)
                    </span>
                    <div className="flex items-center gap-2 text-[12.5px]">
                      <button
                        type="button"
                        onClick={() => toggleAllForms(true)}
                        className="text-accent hover:text-accent-hover font-medium cursor-pointer"
                      >
                        Pilih semua
                      </button>
                      <span className="text-line-strong" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleAllForms(false)}
                        className="text-ink-muted hover:text-ink font-medium cursor-pointer"
                      >
                        Kosongkan
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-[40vh] overflow-y-auto pr-1">
                    {serviceForms.map((item, idx) => {
                      const isDb = DB_PORTS.includes(Number(item.localPort));
                      return (
                        <div
                          key={item.key}
                          className={`rounded-xl border p-4 transition-colors space-y-3 ${
                            item.enabled
                              ? "bg-surface border-accent/40"
                              : "bg-canvas/70 border-line opacity-75"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                updateFormItem(idx, { enabled: !item.enabled })
                              }
                              className="inline-flex items-center gap-2 text-left cursor-pointer"
                            >
                              {item.enabled ? (
                                <CheckSquare className="w-4 h-4 text-accent shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-ink-muted shrink-0" />
                              )}
                              <span className="text-[13px] font-semibold text-ink font-mono tabular-nums">
                                {item.serviceName} ({item.localPort} →{" "}
                                {item.containerPort})
                              </span>
                            </button>

                            <span
                              className={`text-[12px] font-medium ${
                                isDb
                                  ? "text-warn"
                                  : item.enabled
                                    ? "text-ok"
                                    : "text-ink-muted"
                              }`}
                            >
                              {isDb
                                ? "Port database"
                                : item.enabled
                                  ? "Aktif"
                                  : "Dilewati"}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-5">
                              <label className="block text-[12px] text-ink-muted mb-1">
                                Nama Service
                              </label>
                              <input
                                type="text"
                                disabled={!item.enabled}
                                value={item.name}
                                onChange={(e) =>
                                  updateFormItem(idx, { name: e.target.value })
                                }
                                placeholder="Nama service"
                                className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-[13px] text-ink disabled:opacity-60 focus:bg-surface focus:border-accent focus:outline-none"
                              />
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[12px] text-ink-muted mb-1">
                                Protokol
                              </label>
                              <select
                                disabled={!item.enabled}
                                value={item.protocol}
                                onChange={(e) =>
                                  updateFormItem(idx, {
                                    protocol: e.target.value as
                                      | "http"
                                      | "https",
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-canvas border border-line rounded-lg text-[13px] text-ink disabled:opacity-60 focus:bg-surface focus:border-accent focus:outline-none"
                              >
                                <option value="http">http</option>
                                <option value="https">https</option>
                              </select>
                            </div>

                            <div className="sm:col-span-4">
                              <label className="block text-[12px] text-ink-muted mb-1">
                                Port Lokal
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={65535}
                                disabled={!item.enabled}
                                value={item.localPort}
                                onChange={(e) =>
                                  updateFormItem(idx, {
                                    localPort: e.target.value,
                                  })
                                }
                                className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-[13px] text-ink font-mono tabular-nums disabled:opacity-60 focus:bg-surface focus:border-accent focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-6">
                              <label className="block text-[12px] text-ink-muted mb-1">
                                Subdomain
                              </label>
                              <input
                                type="text"
                                disabled={!item.enabled}
                                value={item.subdomain}
                                onChange={(e) =>
                                  updateFormItem(idx, {
                                    subdomain: e.target.value,
                                  })
                                }
                                placeholder="api / web / @"
                                className="w-full px-3 py-1.5 bg-canvas border border-line rounded-lg text-[13px] text-ink font-mono disabled:opacity-60 focus:bg-surface focus:border-accent focus:outline-none"
                              />
                            </div>

                            <div className="sm:col-span-6">
                              <label className="block text-[12px] text-ink-muted mb-1">
                                Domain Cloudflare
                              </label>
                              <select
                                disabled={!item.enabled}
                                value={item.zoneId}
                                onChange={(e) =>
                                  updateFormItem(idx, {
                                    zoneId: e.target.value,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-canvas border border-line rounded-lg text-[13px] text-ink disabled:opacity-60 focus:bg-surface focus:border-accent focus:outline-none"
                              >
                                {zones.map((z) => (
                                  <option key={z.zone_id} value={z.zone_id}>
                                    {z.domain}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {item.enabled && (
                            <div className="text-[12px] text-ink-muted font-mono truncate">
                              <span className="text-accent">
                                https://
                                {buildPreviewHost(item.subdomain, item.zoneId)}
                              </span>{" "}
                              → {item.protocol}://{localHost}:
                              {item.localPort || "?"}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 px-6 py-8 text-center text-[13px] text-ink-muted">
                  {hasScanned
                    ? "Tidak ada port yang terdeteksi pada proyek Compose ini."
                    : "Pilih folder proyek Docker Compose lalu klik Scan untuk melihat daftar service."}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-danger-soft text-[13px] text-danger">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer */}
          <div className="flex justify-end gap-2.5 pt-4 border-t border-line">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-[13px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                (sourceType === "docker_compose" &&
                  activeComposeForms.length === 0)
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-[13px] font-medium text-white transition-colors cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {sourceType === "docker_compose"
                ? `Expose Service (${activeComposeForms.length})`
                : "Buat DNS & Expose"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
