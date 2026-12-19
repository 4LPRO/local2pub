import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { X, FolderOpen, Search, Loader2, AlertCircle, CheckSquare, Square } from "lucide-react";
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

  // State khusus mode Local Port (single form)
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<"http" | "https">("http");
  const [localPort, setLocalPort] = useState("3000");
  const [zoneId, setZoneId] = useState(defaultZoneId);
  const [subdomain, setSubdomain] = useState("");

  // State khusus mode Docker Compose (multi-form hasil scan)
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
      const selected = await open({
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
      setError("Masukkan atau pilih folder proyek Docker Compose terlebih dahulu.");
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
        svcCountMap.set(p.service_name, (svcCountMap.get(p.service_name) ?? 0) + 1);
      }

      const forms: ScannedServiceForm[] = ports.map((p, idx) => {
        const hasMultiplePortsForSameSvc = (svcCountMap.get(p.service_name) ?? 0) > 1;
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
          enabled: !isDbPort, // Port DB otomatis tidak dicentang demi keamanan, tapi tetap bisa diaktifkan manual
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
        setError("Tidak ada mapping port yang ditemukan di file Docker Compose tersebut.");
      }
    } catch (err) {
      setError(typeof err === "string" ? err : "Gagal mendeteksi port Compose.");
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
    setServiceForms((prev) => prev.map((item) => ({ ...item, enabled: enableAll })));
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
        setError(typeof err === "string" ? err : "Gagal menambahkan service.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Mode Docker Compose (Multi-Form)
    if (!composePath.trim()) {
      setError("Pilih folder proyek Docker Compose terlebih dahulu.");
      return;
    }
    if (serviceForms.length === 0) {
      setError("Klik Scan terlebih dahulu untuk memuat daftar service dari Docker Compose.");
      return;
    }
    if (activeComposeForms.length === 0) {
      setError("Pilih (centang) minimal 1 service untuk diaktifkan dan di-expose.");
      return;
    }

    // Validasi semua form yang dicentang sebelum mulai eksekusi
    const seenHostnames = new Set<string>();
    for (const item of activeComposeForms) {
      const pNum = Number(item.localPort);
      if (!Number.isInteger(pNum) || pNum <= 0 || pNum > 65535) {
        setError(`Port tidak valid pada service "${item.name || item.serviceName}".`);
        return;
      }
      if (!item.zoneId) {
        setError(`Pilih domain Cloudflare untuk service "${item.name || item.serviceName}".`);
        return;
      }
      if (!item.subdomain.trim()) {
        setError(`Subdomain wajib diisi pada service "${item.name || item.serviceName}".`);
        return;
      }
      const fullHost = buildPreviewHost(item.subdomain, item.zoneId);
      if (seenHostnames.has(fullHost)) {
        setError(`Hostname duplikat terdeteksi: ${fullHost}. Gunakan subdomain berbeda tiap port.`);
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
        // Sisakan hanya yang belum berhasil agar user tidak submit ganda
        setServiceForms((prev) => prev.filter((f) => !succeededKeys.has(f.key)));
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
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header Modal */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <h3 className="text-base font-semibold text-slate-100">
            Tambah Rute Tunnel Baru
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Tab Pilihan Sumber */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-950 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setSourceType("local_port");
                setError(null);
              }}
              className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                sourceType === "local_port"
                  ? "bg-orange-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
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
              className={`py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                sourceType === "docker_compose"
                  ? "bg-orange-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Docker Compose
            </button>
          </div>

          {sourceType === "local_port" ? (
            /* ================= MODE LOCAL PORT (1 FORM) ================= */
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nama Service
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Frontend Vite"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Proto
                    </label>
                    <select
                      value={protocol}
                      onChange={(e) =>
                        setProtocol(e.target.value as "http" | "https")
                      }
                      style={{ colorScheme: "dark" }}
                      className="w-full px-2 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100"
                    >
                      <option value="http" className="bg-slate-900 text-slate-100">
                        http
                      </option>
                      <option value="https" className="bg-slate-900 text-slate-100">
                        https
                      </option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Port Lokal
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={localPort}
                      onChange={(e) => setLocalPort(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Domain Cloudflare
                  </label>
                  <select
                    value={zoneId}
                    onChange={(e) => setZoneId(e.target.value)}
                    style={{ colorScheme: "dark" }}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100"
                  >
                    {zones.map((z) => (
                      <option
                        key={z.zone_id}
                        value={z.zone_id}
                        className="bg-slate-900 text-slate-100"
                      >
                        {z.domain}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Subdomain
                  </label>
                  <input
                    type="text"
                    value={subdomain}
                    onChange={(e) => setSubdomain(e.target.value)}
                    placeholder="app"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-400">
                Hostname publik:{" "}
                <span className="text-orange-400 font-mono">
                  https://{buildPreviewHost(subdomain, zoneId)}
                </span>{" "}
                &rarr;{" "}
                <span className="text-slate-200 font-mono">
                  {protocol}://{localHost}:{localPort || "?"}
                </span>
              </div>
            </div>
          ) : (
            /* ================= MODE DOCKER COMPOSE (MULTI-FORM HASIL SCAN) ================= */
            <div className="space-y-4">
              {/* Step 1: Pilih Folder & Scan */}
              <div className="space-y-2 bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                <label className="block text-xs font-medium text-slate-300">
                  1. Pilih Folder Proyek Docker Compose &amp; Scan
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={composePath}
                    onChange={(e) => setComposePath(e.target.value)}
                    placeholder="/home/user/projects/my-compose-app"
                    className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 font-mono"
                  />
                  <button
                    type="button"
                    onClick={handlePickFolder}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Pilih
                  </button>
                  <button
                    type="button"
                    disabled={detecting || !composePath.trim()}
                    onClick={() => handleDetectPorts()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
                  >
                    {detecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    Scan
                  </button>
                </div>
              </div>

              {/* Step 2: Multi-Form untuk setiap service hasil scan */}
              {serviceForms.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-300">
                      2. Atur Service yang Akan Diaktifkan ({activeComposeForms.length}/
                      {serviceForms.length} dipilih)
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => toggleAllForms(true)}
                        className="text-orange-400 hover:text-orange-300 cursor-pointer"
                      >
                        Pilih Semua
                      </button>
                      <span className="text-slate-600">|</span>
                      <button
                        type="button"
                        onClick={() => toggleAllForms(false)}
                        className="text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        Nonaktifkan Semua
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
                    {serviceForms.map((item, idx) => {
                      const isDb = DB_PORTS.includes(Number(item.localPort));
                      return (
                        <div
                          key={item.key}
                          className={`rounded-xl border p-3.5 transition-colors space-y-3 ${
                            item.enabled
                              ? "bg-slate-950/90 border-orange-500/40"
                              : "bg-slate-950/40 border-slate-800/80 opacity-60"
                          }`}
                        >
                          {/* Baris Header Kartu: Toggle Aktif/Tidak + Info Container */}
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                updateFormItem(idx, { enabled: !item.enabled })
                              }
                              className="inline-flex items-center gap-2 text-left cursor-pointer"
                            >
                              {item.enabled ? (
                                <CheckSquare className="w-4 h-4 text-orange-400 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-500 shrink-0" />
                              )}
                              <span className="text-xs font-semibold text-slate-100 font-mono">
                                {item.serviceName} ({item.localPort}&rarr;
                                {item.containerPort})
                              </span>
                            </button>

                            <div className="flex items-center gap-2">
                              {isDb && (
                                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-300">
                                  Port DB
                                </span>
                              )}
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                                  item.enabled
                                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                    : "bg-slate-800 text-slate-400"
                                }`}
                              >
                                {item.enabled ? "Aktif" : "Skip"}
                              </span>
                            </div>
                          </div>

                          {/* Input Detail per Service (Nama, Proto, Port, Subdomain, Domain) */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-5">
                              <label className="block text-[11px] text-slate-400 mb-1">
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
                                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 disabled:opacity-50"
                              />
                            </div>

                            <div className="sm:col-span-3">
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Proto
                              </label>
                              <select
                                disabled={!item.enabled}
                                value={item.protocol}
                                onChange={(e) =>
                                  updateFormItem(idx, {
                                    protocol: e.target.value as "http" | "https",
                                  })
                                }
                                style={{ colorScheme: "dark" }}
                                className="w-full px-2 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 disabled:opacity-50"
                              >
                                <option value="http" className="bg-slate-900 text-slate-100">
                                  http
                                </option>
                                <option value="https" className="bg-slate-900 text-slate-100">
                                  https
                                </option>
                              </select>
                            </div>

                            <div className="sm:col-span-4">
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Port Lokal
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={65535}
                                disabled={!item.enabled}
                                value={item.localPort}
                                onChange={(e) =>
                                  updateFormItem(idx, { localPort: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 font-mono disabled:opacity-50"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-6">
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Subdomain
                              </label>
                              <input
                                type="text"
                                disabled={!item.enabled}
                                value={item.subdomain}
                                onChange={(e) =>
                                  updateFormItem(idx, { subdomain: e.target.value })
                                }
                                placeholder="api / web / @"
                                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 font-mono disabled:opacity-50"
                              />
                            </div>

                            <div className="sm:col-span-6">
                              <label className="block text-[11px] text-slate-400 mb-1">
                                Domain Cloudflare
                              </label>
                              <select
                                disabled={!item.enabled}
                                value={item.zoneId}
                                onChange={(e) =>
                                  updateFormItem(idx, { zoneId: e.target.value })
                                }
                                style={{ colorScheme: "dark" }}
                                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 disabled:opacity-50"
                              >
                                {zones.map((z) => (
                                  <option
                                    key={z.zone_id}
                                    value={z.zone_id}
                                    className="bg-slate-900 text-slate-100"
                                  >
                                    {z.domain}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {item.enabled && (
                            <div className="text-[11px] text-slate-400 font-mono pt-0.5 truncate">
                              URL:{" "}
                              <span className="text-orange-400">
                                https://{buildPreviewHost(item.subdomain, item.zoneId)}
                              </span>{" "}
                              &rarr;{" "}
                              <span className="text-slate-300">
                                {item.protocol}://{localHost}:{item.localPort || "?"}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-6 text-center text-xs text-slate-400">
                  {hasScanned
                    ? "Tidak ada port yang terdeteksi pada proyek Compose ini."
                    : "Pilih folder proyek Docker Compose di atas lalu klik Scan untuk memunculkan form konfigurasi tiap service."}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer Tombol Submit */}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                (sourceType === "docker_compose" && activeComposeForms.length === 0)
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {sourceType === "docker_compose"
                ? `Generate & Jalankan Compose (${activeComposeForms.length})`
                : "Buat DNS & Expose"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
