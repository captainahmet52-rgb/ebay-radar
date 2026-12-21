"use client";

// "Paketin açıldı!" tam ekran Telegram bağlama penceresi (müşteri paneli kabuğunda).
// Karar: sunucudaki /api/user/telegram-welcome (tüm platformlar tek kontrol) + yerel "Sonra bağlarım" kaydı.
// Jeton yalnız pencere açıkken üretilir; 15 dk dolmadan QR kendiliğinden yenilenir.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { CheckCircle2, Send } from "lucide-react";
import { makeTelegramQr, requestTelegramLink } from "@/lib/telegram-link-client";
import {
  WELCOME_DISMISS_STORAGE_KEY,
  WELCOME_SUCCESS_MS,
  isWelcomePathAllowed,
  msUntilRenewal,
  shouldShowWelcome,
  type WelcomeStatus,
} from "@/lib/telegram-welcome";

const STATUS_URL = "/api/user/telegram-welcome";
const REVALIDATE_IDLE_MS = 60_000;
const POLL_OPEN_MS = 3_000;
const QR_CSS_PX = 320;
const QR_RENDER_PX = 640;
const QR_QUIET_MODULES = 4;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Phase = "idle" | "open" | "success";
interface QrState {
  url: string | null;
  dataUrl: string | null;
  error: string | null;
}

const fetcher = async (url: string): Promise<WelcomeStatus> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as WelcomeStatus;
};

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(WELCOME_DISMISS_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Pencere açıkken bağlama bağlantısı üretir ve süresi dolmadan yeniler. */
function useLiveTelegramQr(active: boolean, retry: number): QrState {
  const [state, setState] = useState<QrState>({ url: null, dataUrl: null, error: null });
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    async function renew() {
      try {
        const link = await requestTelegramLink("customer");
        if (cancelled) return;
        if (!link.ok) {
          setState((s) => ({ ...s, error: link.error }));
          return;
        }
        const dataUrl = await makeTelegramQr(link.url, QR_RENDER_PX, QR_QUIET_MODULES).catch(() => null);
        if (cancelled) return;
        setState({ url: link.url, dataUrl, error: null });
        if (link.expiresAt) timer = setTimeout(() => void renew(), msUntilRenewal(link.expiresAt, Date.now()));
      } catch {
        if (!cancelled) setState((s) => ({ ...s, error: "Bağlantı kurulamadı, internetini kontrol et" }));
      }
    }
    void renew();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, retry]);
  return state;
}

export function TelegramWelcomeDialog() {
  const pathname = usePathname();
  const { status: authStatus } = useSession();
  const [phase, setPhase] = useState<Phase>("idle");
  const [dismissedKey, setDismissedKey] = useState<string | null | undefined>(undefined);
  const [retry, setRetry] = useState(0);

  const enabled = authStatus === "authenticated" && isWelcomePathAllowed(pathname);
  // 60 sn'de bir + odakta yeniden kontrol; bağlanınca durur.
  const { data, mutate } = useSWR<WelcomeStatus>(enabled ? STATUS_URL : null, fetcher, {
    revalidateOnFocus: true,
    refreshInterval: (d) => (d?.linked ? 0 : REVALIDATE_IDLE_MS),
  });

  // Pencere açıkken bağlandı mı diye sık bak
  useEffect(() => {
    if (phase !== "open") return;
    const t = setInterval(() => void mutate(), POLL_OPEN_MS);
    return () => clearInterval(t);
  }, [phase, mutate]);

  useEffect(() => setDismissedKey(readDismissed()), []);

  const show = dismissedKey !== undefined && shouldShowWelcome(data, dismissedKey);

  useEffect(() => {
    if (phase === "idle" && show) setPhase("open");
    else if (phase === "open" && data?.linked) setPhase("success");
    else if (phase === "open" && !show) setPhase("idle");
  }, [phase, show, data?.linked]);

  useEffect(() => {
    if (phase !== "success") return;
    const t = setTimeout(() => setPhase("idle"), WELCOME_SUCCESS_MS);
    return () => clearTimeout(t);
  }, [phase]);

  const dismiss = useCallback(() => {
    const key = data?.packageKey ?? null;
    if (key) {
      try {
        window.localStorage.setItem(WELCOME_DISMISS_STORAGE_KEY, key);
      } catch {
        // depolama kapalıysa bu oturumda yine de kapanır
      }
      setDismissedKey(key);
    }
    setPhase("idle");
  }, [data?.packageKey]);

  if (phase === "idle") return null;
  return <WelcomeView phase={phase} hasEbay={Boolean(data?.hasEbay)} onDismiss={dismiss} retry={retry} onRetry={() => setRetry((n) => n + 1)} />;
}

function WelcomeView({
  phase,
  hasEbay,
  onDismiss,
  retry,
  onRetry,
}: {
  phase: Phase;
  hasEbay: boolean;
  onDismiss: () => void;
  retry: number;
  onRetry: () => void;
}) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const qr = useLiveTelegramQr(phase === "open", retry);

  // Odak tuzağı, Esc ve odağı geri verme
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        dismissRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, []);

  const done = phase === "success";
  const alerts = hasEbay ? "Siparişler ve eBay uyarıları" : "Siparişler ve uyarılar";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--scrim)] p-3 backdrop-blur-sm sm:p-6">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={done ? undefined : descId}
        tabIndex={-1}
        className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-[var(--r-card)] border border-[var(--line)] bg-[var(--surface)] p-6 text-center text-[var(--txt)] shadow-[var(--shadow-lg)] outline-none sm:p-8"
      >
        {done ? (
          <div role="status" className="flex flex-col items-center gap-3 py-8">
            <CheckCircle2 aria-hidden="true" className="h-16 w-16 text-[var(--tag)]" />
            <h2 id={titleId} className="text-2xl font-bold">Telegram bağlandı</h2>
          </div>
        ) : (
          <>
            <span aria-hidden="true" className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--octo-50)] text-[var(--octo)]">
              <Send className="h-6 w-6" />
            </span>
            <h2 id={titleId} className="text-2xl font-bold sm:text-3xl">Paketin açıldı!</h2>
            <p id={descId} className="mx-auto mt-2 max-w-sm text-sm text-[var(--muted)] sm:text-base">
              <span className="hidden sm:inline">Telefonunun kamerasıyla okut, Telegram&apos;da Başlat&apos;a bas. </span>
              <span className="sm:hidden">Telegram&apos;ı aç, Başlat&apos;a bas. </span>
              {alerts} telefonuna gelsin.
            </p>

            <div className="mt-5" aria-busy={!qr.url && !qr.error}>
              {/* Masaüstü: büyük QR (beyaz zemin + sessiz bölge, koyu temada da okunur) */}
              <div className="mx-auto hidden aspect-square w-[320px] max-w-full items-center justify-center rounded-2xl bg-white p-3 sm:flex">
                {qr.dataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr.dataUrl} alt="Telegram bağlama QR kodu: telefon kamerasıyla okut" width={QR_CSS_PX} height={QR_CSS_PX} className="h-full w-full" />
                ) : (
                  <span className="text-sm text-slate-600">{qr.error ? "QR hazırlanamadı" : "QR hazırlanıyor…"}</span>
                )}
              </div>
              {/* Telefon: aynı ekranda QR işe yaramaz, ana eylem düğme */}
              {qr.url ? (
                <a href={qr.url} target="_blank" rel="noopener noreferrer" className="ln-btn ln-btn-fill !min-h-[56px] w-full !text-lg sm:!hidden">
                  <Send aria-hidden="true" className="h-5 w-5" /> Telegram&apos;ı aç
                </a>
              ) : (
                <button type="button" disabled className="ln-btn ln-btn-fill !min-h-[56px] w-full !text-lg opacity-60 sm:!hidden">
                  {qr.error ? "Bağlantı hazırlanamadı" : "Hazırlanıyor…"}
                </button>
              )}
              {qr.url && (
                <a href={qr.url} target="_blank" rel="noopener noreferrer" className="mt-3 hidden text-sm text-[var(--octo-700)] underline sm:inline-block">
                  QR okutamıyor musun? Telegram&apos;ı buradan aç
                </a>
              )}
              {qr.error && (
                <p role="alert" className="mt-3 text-sm text-[var(--rose-700)]">
                  {qr.error}{" "}
                  <button type="button" onClick={onRetry} className="underline">
                    Tekrar dene
                  </button>
                </p>
              )}
            </div>

            <button type="button" onClick={onDismiss} className="ln-btn ln-btn-line mt-5 w-full sm:!w-auto">
              Sonra bağlarım
            </button>
          </>
        )}
      </div>
    </div>
  );
}
