import { useState } from "react";
import { BookOpen, KeyRound } from "lucide-react";
import type { AppSettings, CloudflareMeta } from "../types";

interface SettingsViewProps {
  cloudflare: CloudflareMeta;
  deviceName: string;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onChangeToken: () => void;
  onOpenTutorial: () => void;
}

export function SettingsView({
  cloudflare,
  deviceName,
  settings,
  onUpdateSettings,
  onChangeToken,
  onOpenTutorial,
}: SettingsViewProps) {
  const [saving, setSaving] = useState(false);

  const toggleSetting = async (key: keyof AppSettings) => {
    setSaving(true);
    try {
      await onUpdateSettings({
        ...settings,
        [key]: !settings[key],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      {/* Section 1: Akun & Tunnel */}
      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-line">
          <h2 className="text-[15px] font-semibold text-ink">
            Koneksi Cloudflare
          </h2>
          <p className="text-[13px] text-ink-muted mt-0.5">
            Informasi akun dan master tunnel yang terhubung ke perangkat ini.
          </p>
        </div>

        <dl className="divide-y divide-line text-[13.5px]">
          <div className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-ink-muted">Akun</dt>
            <dd className="text-ink font-medium">{cloudflare.account_name || "-"}</dd>
          </div>
          <div className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-ink-muted">Nama Tunnel</dt>
            <dd className="text-ink font-mono text-[13px]">
              {cloudflare.tunnel_name || "-"}
            </dd>
          </div>
          <div className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <dt className="text-ink-muted">Perangkat</dt>
            <dd className="text-ink font-mono text-[13px]">{deviceName}</dd>
          </div>
          <div className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <dt className="text-ink-muted shrink-0">
              Domain Aktif ({cloudflare.zones.length})
            </dt>
            <dd className="text-ink font-mono text-[13px] sm:text-right">
              {cloudflare.zones.length > 0
                ? cloudflare.zones.map((z) => z.domain).join(" · ")
                : "-"}
            </dd>
          </div>
        </dl>

        <div className="px-6 py-4 border-t border-line bg-canvas/50 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onChangeToken}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-surface border border-line hover:border-line-strong text-[13px] font-medium text-ink transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-ink-secondary" />
            Ganti API Token
          </button>

          <button
            type="button"
            onClick={onOpenTutorial}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] font-medium text-accent hover:bg-accent-soft transition-colors whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            Lihat panduan token
          </button>
        </div>
      </section>

      {/* Section 2: Perilaku Aplikasi */}
      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-line">
          <h2 className="text-[15px] font-semibold text-ink">
            Perilaku Aplikasi
          </h2>
          <p className="text-[13px] text-ink-muted mt-0.5">
            Atur bagaimana local2pub berjalan di latar belakang.
          </p>
        </div>

        <div className="divide-y divide-line">
          <label className="px-6 py-4 flex items-center justify-between gap-6 cursor-pointer hover:bg-canvas/40 transition-colors">
            <div>
              <div className="text-[14px] font-medium text-ink">
                Jalankan otomatis saat boot OS
              </div>
              <div className="text-[13px] text-ink-muted mt-0.5">
                Membuka local2pub di latar belakang saat login sistem.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.auto_start_on_boot}
              disabled={saving}
              onChange={() => toggleSetting("auto_start_on_boot")}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-line-strong rounded-full peer peer-checked:bg-accent relative shrink-0 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:shadow-xs after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 peer-disabled:opacity-50" />
          </label>

          <label className="px-6 py-4 flex items-center justify-between gap-6 cursor-pointer hover:bg-canvas/40 transition-colors">
            <div>
              <div className="text-[14px] font-medium text-ink">
                Hubungkan tunnel saat aplikasi dibuka
              </div>
              <div className="text-[13px] text-ink-muted mt-0.5">
                Otomatis menyalakan sidecar cloudflared jika terdapat rute aktif.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.auto_connect_on_launch}
              disabled={saving}
              onChange={() => toggleSetting("auto_connect_on_launch")}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-line-strong rounded-full peer peer-checked:bg-accent relative shrink-0 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:shadow-xs after:transition-transform peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 peer-disabled:opacity-50" />
          </label>
        </div>
      </section>
    </div>
  );
}
