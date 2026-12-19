import { useState, useEffect, useRef } from "react";
import { Terminal, Settings, Trash2 } from "lucide-react";
import type { AppSettings, TunnelLogPayload } from "../types";

interface LogDrawerProps {
  logs: TunnelLogPayload[];
  settings: AppSettings;
  onClearLogs: () => void;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
}

export function LogDrawer({
  logs,
  settings,
  onClearLogs,
  onUpdateSettings,
}: LogDrawerProps) {
  const [tab, setTab] = useState<"logs" | "settings">("logs");
  const [saving, setSaving] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (tab === "logs") {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs.length, tab]);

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
    <section className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-slate-950/60">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab("logs")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              tab === "logs"
                ? "bg-slate-800 text-slate-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-orange-400" />
            Live Logs ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("settings")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              tab === "settings"
                ? "bg-slate-800 text-slate-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-slate-400" />
            Pengaturan
          </button>
        </div>

        {tab === "logs" && logs.length > 0 && (
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Bersihkan
          </button>
        )}
      </div>

      {tab === "logs" ? (
        <div className="h-44 overflow-y-auto p-3.5 font-mono text-[11px] leading-relaxed bg-slate-950 text-slate-300 space-y-1">
          {logs.length === 0 ? (
            <p className="text-slate-600">
              Menunggu log dari sidecar cloudflared...
            </p>
          ) : (
            logs.map((entry, idx) => (
              <div key={`${entry.timestamp}-${idx}`} className="flex gap-2.5">
                <span className="text-slate-600 shrink-0">
                  [{entry.timestamp}]
                </span>
                <span className="break-all">{entry.message}</span>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>
      ) : (
        <div className="p-4 space-y-3 text-xs">
          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">
                Auto-start saat boot OS
              </div>
              <div className="text-slate-500 mt-0.5">
                Jalankan local2pub di background saat login sistem Linux.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.auto_start_on_boot}
              disabled={saving}
              onChange={() => toggleSetting("auto_start_on_boot")}
              className="w-4 h-4 accent-orange-500 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">
                Auto-connect tunnel saat aplikasi dibuka
              </div>
              <div className="text-slate-500 mt-0.5">
                Otomatis menyalakan sidecar cloudflared jika ada rute aktif.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.auto_connect_on_launch}
              disabled={saving}
              onChange={() => toggleSetting("auto_connect_on_launch")}
              className="w-4 h-4 accent-orange-500 cursor-pointer"
            />
          </label>
        </div>
      )}
    </section>
  );
}
