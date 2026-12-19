import { useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
} from "lucide-react";

interface TokenTutorialProps {
  /** Compact side-by-side mode inside onboarding vs full-page guide tab */
  variant?: "embedded" | "page";
}

const PERMISSIONS = [
  {
    scope: "Account",
    resource: "Cloudflare Tunnel",
    access: "Edit",
    purpose: "Buat tunnel & sinkronisasi ingress",
  },
  {
    scope: "Zone",
    resource: "DNS",
    access: "Edit",
    purpose: "Cek konflik & kelola record CNAME",
  },
  {
    scope: "Zone",
    resource: "Zone",
    access: "Read",
    purpose: "Deteksi domain aktif otomatis",
  },
];

const STEPS = [
  { id: 1, label: "Buka Menu" },
  { id: 2, label: "Atur Izin" },
  { id: 3, label: "Simpan & Pakai" },
] as const;

export function TokenTutorial({ variant = "embedded" }: TokenTutorialProps) {
  const [step, setStep] = useState<number>(1);
  const [copiedName, setCopiedName] = useState(false);

  const handleCopyTokenName = async () => {
    try {
      await navigator.clipboard.writeText("local2pub-desktop");
      setCopiedName(true);
      window.setTimeout(() => setCopiedName(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted preview contexts
    }
  };

  return (
    <div
      className={`bg-surface border border-line rounded-xl ${
        variant === "page" ? "max-w-2xl" : "w-full"
      }`}
    >
      {/* Header + Step Switcher */}
      <div className="px-6 pt-6 pb-4 border-b border-line">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <div>
            <h2 className="text-[16px] font-semibold text-ink tracking-tight">
              Panduan Membuat API Token
            </h2>
            <p className="text-[13px] text-ink-muted mt-0.5">
              Cukup 3 langkah singkat — hanya perlu dilakukan sekali.
            </p>
          </div>
          <span className="text-[12px] text-ink-muted tabular-nums whitespace-nowrap shrink-0">
            {step} / 3
          </span>
        </div>

        {/* Segmented Step Control (interactive tabs, clean low-noise) */}
        <div
          className="grid grid-cols-3 gap-1 p-1 bg-surface-muted rounded-lg"
          role="tablist"
          aria-label="Langkah pembuatan API Token Cloudflare"
        >
          {STEPS.map((item) => {
            const active = step === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStep(item.id)}
                className={`py-2 px-2.5 rounded-md text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-surface text-ink shadow-[0_1px_2px_rgba(23,32,48,0.06)]"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <span className="tabular-nums mr-1.5 opacity-70">
                  {item.id}.
                </span>
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Body (1 focused chunk at a time to reduce cognitive load) */}
      <div className="px-6 py-6 text-[13.5px] leading-relaxed text-ink-secondary min-h-[268px]">
        {step === 1 && (
          <div className="space-y-5">
            <p className="text-ink-muted text-[13px]">
              Pastikan Anda membuka menu profil akun, bukan halaman salah satu
              domain.
            </p>

            <ol className="space-y-3.5">
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-surface-muted text-ink text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  1
                </span>
                <div>
                  Masuk ke{" "}
                  <a
                    href="https://dash.cloudflare.com/profile/api-tokens"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-accent hover:text-accent-hover underline underline-offset-4 decoration-accent/30 hover:decoration-accent"
                  >
                    dash.cloudflare.com
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </li>

              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-surface-muted text-ink text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  2
                </span>
                <div>
                  Klik <span className="font-medium text-ink">ikon profil</span>{" "}
                  di pojok kanan atas, lalu pilih{" "}
                  <span className="font-medium text-ink">My Profile</span>.
                </div>
              </li>

              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-surface-muted text-ink text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  3
                </span>
                <div>
                  Di menu kiri, buka{" "}
                  <span className="font-medium text-ink">API Tokens</span>, lalu
                  klik <span className="font-medium text-ink">Create Token</span>.
                </div>
              </li>
            </ol>

            <div className="pt-2">
              <a
                href="https://dash.cloudflare.com/profile/api-tokens"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent-soft text-accent hover:bg-accent/15 text-[13px] font-medium transition-colors"
              >
                Buka Halaman API Tokens Cloudflare
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <p>
              Pilih <span className="font-medium text-ink">Create Custom Token</span>{" "}
              (klik <span className="font-medium text-ink">Get started</span>) agar
              izin tetap minimal dan aman.
            </p>

            {/* Token name with 1-click copy */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-surface-muted">
              <div className="text-[12.5px]">
                <span className="text-ink-muted mr-2">Token name</span>
                <code className="font-mono text-ink font-medium">
                  local2pub-desktop
                </code>
              </div>
              <button
                type="button"
                onClick={handleCopyTokenName}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium text-ink-secondary hover:text-ink hover:bg-surface transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedName ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-ok" />
                    Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Salin
                  </>
                )}
              </button>
            </div>

            {/* Minimal Permissions Table */}
            <div className="overflow-x-auto">
              <p className="text-[12.5px] font-medium text-ink mb-2">
                Permissions
              </p>
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-ink-muted font-medium">
                    <th className="py-2 pr-3 font-medium">Scope</th>
                    <th className="py-2 pr-3 font-medium">Resource</th>
                    <th className="py-2 pr-3 font-medium">Akses</th>
                    <th className="py-2 font-medium hidden sm:table-cell">
                      Fungsi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {PERMISSIONS.map((row) => (
                    <tr key={`${row.scope}-${row.resource}`}>
                      <td className="py-2.5 pr-3 font-mono text-ink-secondary whitespace-nowrap">
                        {row.scope}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-ink whitespace-nowrap">
                        {row.resource}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-medium text-accent whitespace-nowrap">
                        {row.access}
                      </td>
                      <td className="py-2.5 text-ink-muted hidden sm:table-cell">
                        {row.purpose}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Resource Scope Summary */}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 pt-1 text-[12.5px]">
              <div>
                <dt className="text-ink-muted">Account Resources</dt>
                <dd className="text-ink font-medium mt-0.5">
                  Include → pilih akun Anda
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Zone Resources</dt>
                <dd className="text-ink font-medium mt-0.5">
                  Include → All zones (atau domain spesifik)
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-ink-muted">IP Filtering &amp; TTL</dt>
                <dd className="text-ink-secondary mt-0.5">
                  Biarkan kosong jika tidak perlu pembatasan IP atau masa
                  berlaku khusus.
                </dd>
              </div>
            </dl>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <ol className="space-y-3.5">
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-surface-muted text-ink text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  1
                </span>
                <div>
                  Klik{" "}
                  <span className="font-medium text-ink">
                    Continue to summary
                  </span>
                  , periksa ulang 3 izin di langkah sebelumnya, lalu klik{" "}
                  <span className="font-medium text-ink">Create Token</span>.
                </div>
              </li>

              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-surface-muted text-ink text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  2
                </span>
                <div>
                  <span className="font-medium text-ink">
                    Salin token segera.
                  </span>{" "}
                  Cloudflare hanya menampilkannya satu kali setelah dibuat.
                </div>
              </li>

              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-surface-muted text-ink text-[12px] font-medium flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  3
                </span>
                <div>
                  Tempel token pada kolom{" "}
                  <span className="font-medium text-ink">
                    Cloudflare API Token
                  </span>
                  {variant === "embedded" ? " di sebelah kiri" : " di menu Pengaturan"}
                  , lalu klik{" "}
                  <span className="font-medium text-ink">
                    Verifikasi &amp; Hubungkan
                  </span>
                  .
                </div>
              </li>
            </ol>

            <div className="px-4 py-3 rounded-lg bg-surface-muted text-[12.5px] text-ink-secondary">
              Setelah terhubung, aplikasi otomatis memverifikasi token, membaca
              daftar domain aktif, menyiapkan master tunnel, dan menyimpan
              kredensial dengan aman di OS keyring perangkat.
            </div>
          </div>
        )}
      </div>

      {/* Footer Prev / Next */}
      <div className="px-6 py-3.5 border-t border-line flex items-center justify-between">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          disabled={step === 1}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium text-ink-secondary hover:text-ink hover:bg-surface-muted disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          Sebelumnya
        </button>

        {step < 3 ? (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(3, s + 1))}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-accent hover:bg-accent-soft transition-colors cursor-pointer"
          >
            Langkah berikutnya
            <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <span className="text-[12.5px] text-ok font-medium">
            Siap digunakan
          </span>
        )}
      </div>
    </div>
  );
}
