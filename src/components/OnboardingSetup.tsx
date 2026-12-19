import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ShieldCheck, KeyRound, Loader2, AlertCircle, Globe } from "lucide-react";
import type { PersistedState } from "../types";

interface OnboardingSetupProps {
  defaultTunnelName: string;
  onCompleted: (nextState: PersistedState) => void;
}

export function OnboardingSetup({
  defaultTunnelName,
  onCompleted,
}: OnboardingSetupProps) {
  const [apiToken, setApiToken] = useState("");
  const [tunnelName, setTunnelName] = useState(defaultTunnelName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!apiToken.trim()) {
      setError("Masukkan Cloudflare API Token terlebih dahulu.");
      return;
    }

    setLoading(true);
    try {
      const updated = await invoke<PersistedState>("setup_cloudflare", {
        apiToken: apiToken.trim(),
        customTunnelName: tunnelName.trim() || null,
      });
      setApiToken("");
      onCompleted(updated);
    } catch (err) {
      setError(typeof err === "string" ? err : "Gagal menghubungkan ke Cloudflare.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto py-8 px-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-xl">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2.5 rounded-lg bg-orange-500/15 text-orange-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Setup Awal Cloudflare Zero Trust
            </h2>
            <p className="text-xs text-slate-400">
              Dilakukan sekali saja. DNS CNAME &amp; Ingress multi-port akan dibuat otomatis.
            </p>
          </div>
        </div>

        <div className="bg-slate-950/70 border border-slate-800/80 rounded-lg p-3.5 mb-5 text-xs text-slate-300 space-y-1.5">
          <div className="flex items-center gap-1.5 font-medium text-slate-200">
            <Globe className="w-3.5 h-3.5 text-orange-400" />
            Permission API Token yang dibutuhkan:
          </div>
          <ul className="list-disc list-inside text-slate-400 space-y-0.5">
            <li>Account &rarr; Cloudflare Tunnel &rarr; Edit</li>
            <li>Zone &rarr; DNS &rarr; Edit (untuk domain yang ingin dipakai)</li>
          </ul>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Cloudflare API Token
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                placeholder="cf_token_..."
                disabled={loading}
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Nama Master Tunnel (Perangkat Ini)
            </label>
            <input
              type="text"
              value={tunnelName}
              onChange={(e) => setTunnelName(e.target.value)}
              placeholder="local2pub-linux-dev"
              disabled={loading}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-orange-500"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Memverifikasi &amp; Menyiapkan Tunnel...
              </>
            ) : (
              "Hubungkan & Deteksi Domain Otomatis"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
