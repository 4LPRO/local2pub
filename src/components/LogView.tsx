import { useEffect, useRef, useState } from "react";
import { Check, Copy, ScrollText, Trash2 } from "lucide-react";
import type { TunnelLogPayload } from "../types";

interface LogViewProps {
  logs: TunnelLogPayload[];
  onClearLogs: () => void;
}

export function LogView({ logs, onClearLogs }: LogViewProps) {
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs.length]);

  const handleCopyAll = async () => {
    if (logs.length === 0) return;
    const text = logs
      .map((entry) => `[${entry.timestamp}] ${entry.message}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="bg-surface border border-line rounded-xl overflow-hidden flex flex-col">
      <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
          <ScrollText className="w-4 h-4 text-ink-muted" />
          <span>Aktivitas Sidecar</span>
          <span className="text-ink-muted font-normal tabular-nums">
            · {logs.length} baris
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={handleCopyAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-muted disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-ok" />
                Tersalin
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Salin log
              </>
            )}
          </button>

          <button
            type="button"
            disabled={logs.length === 0}
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium text-ink-secondary hover:text-danger hover:bg-danger-soft disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Bersihkan
          </button>
        </div>
      </div>

      <div className="h-[460px] overflow-y-auto p-5 font-mono text-[12.5px] leading-relaxed bg-canvas/70 text-ink-secondary space-y-1.5">
        {logs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center font-sans">
            <p className="text-[14px] font-medium text-ink-secondary">
              Belum ada log tunnel
            </p>
            <p className="text-[13px] text-ink-muted mt-1 max-w-xs">
              Log akan muncul otomatis saat tunnel dijalankan atau rute service
              disinkronkan.
            </p>
          </div>
        ) : (
          logs.map((entry, idx) => (
            <div
              key={`${entry.timestamp}-${idx}`}
              className="flex items-baseline gap-3 py-0.5"
            >
              <span className="text-ink-muted tabular-nums shrink-0 text-[12px]">
                {entry.timestamp}
              </span>
              <span className="break-words text-ink">{entry.message}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
