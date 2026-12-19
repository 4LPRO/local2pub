import { useState } from "react";
import { invoke } from "../lib/tauriBridge";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
} from "lucide-react";
import type { PersistedState } from "../types";
import { TokenTutorial } from "./TokenTutorial";

interface OnboardingSetupProps {
  defaultTunnelName: string;
  canCancel?: boolean;
  onCancel?: () => void;
  onCompleted: (nextState: PersistedState) => void;
}

export function OnboardingSetup({
  defaultTunnelName,
  canCancel = false,
  onCancel,
  onCompleted,
}: OnboardingSetupProps) {
  const [apiToken, setApiToken] = useState("");
  const [showToken, setShowToken] = useState(false);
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
      setError(
        typeof err === "string" ? err : "Gagal menghubungkan ke Cloudflare."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto py-8 sm:py-12 px-4 sm:px-6">
      {canCancel && onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke dashboard
        </button>
      )}

      {/* Heading */}
      <div className="mb-8 max-w-xl">
        <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-tight text-ink leading-tight">
          Hubungkan Cloudflare Tunnel
        </h1>
        <p className="text-[14.5px] text-ink-secondary mt-2 leading-relaxed">
          Masukkan API Token sekali saja. Daftar domain, DNS CNAME, dan aturan
          ingress akan disiapkan otomatis.
        </p>
      </div>

      {/* Balanced 2-Column Split: Form (Left) + Minimalist Tutorial (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 bg-surface border border-line rounded-xl p-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="cf-api-token"
                className="block text-[13px] font-medium text-ink mb-1.5"
              >
                Cloudflare API Token
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="cf-api-token"
                  type={showToken ? "text" : "password"}
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Tempel token Anda di sini"
                  disabled={loading}
                  autoComplete="off"
                  className="w-full pl-10 pr-10 py-2.5 bg-canvas border border-line rounded-lg text-[14px] text-ink font-mono placeholder:font-sans placeholder:text-ink-muted focus:bg-surface focus:border-accent focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? "Sembunyikan token" : "Tampilkan token"}
                  className="p-1.5 text-ink-muted hover:text-ink absolute right-2 top-1/2 -translate-y-1/2 rounded-md cursor-pointer"
                >
                  {showToken ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              <p className="text-[12px] text-ink-muted mt-1.5">
                Belum punya token? Ikuti panduan 3 langkah di samping.
              </p>
            </div>

            <div>
              <label
                htmlFor="cf-tunnel-name"
                className="block text-[13px] font-medium text-ink mb-1.5"
              >
                Nama Tunnel
              </label>
              <input
                id="cf-tunnel-name"
                type="text"
                value={tunnelName}
                onChange={(e) => setTunnelName(e.target.value)}
                placeholder="local2pub-desktop"
                disabled={loading}
                className="w-full px-3.5 py-2.5 bg-canvas border border-line rounded-lg text-[14px] text-ink font-mono placeholder:text-ink-muted focus:bg-surface focus:border-accent focus:outline-none transition-colors"
              />
              <p className="text-[12px] text-ink-muted mt-1.5">
                Identitas tunnel untuk perangkat ini di dashboard Cloudflare.
              </p>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-danger-soft text-[13px] text-danger">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-[14px] font-medium transition-colors cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Memverifikasi &amp; menyiapkan tunnel...
                </>
              ) : (
                "Verifikasi & Hubungkan"
              )}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[12px] text-ink-muted pt-1">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Disimpan aman di OS keyring perangkat Anda</span>
            </div>
          </form>
        </div>

        <div className="lg:col-span-7">
          <TokenTutorial variant="embedded" />
        </div>
      </div>
    </div>
  );
}
