"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getProviders, signIn } from "next-auth/react";

export function GoogleButton({ callbackUrl, referralCode }: { callbackUrl: string | null; referralCode?: string | null }) {
  const [enabled, setEnabled] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    getProviders()
      .then((providers) => setEnabled(Boolean(providers?.google)))
      .catch(() => setEnabled(false));
  }, []);

  if (!enabled) return null;

  return (
    <div className="auth-google-wrap">
      <button
        type="button"
        className="auth-google"
        disabled={redirecting}
        onClick={() => {
          setRedirecting(true);
          if (referralCode) document.cookie = `lean_ref=${encodeURIComponent(referralCode)}; path=/; max-age=600; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
          void signIn("google", { callbackUrl: callbackUrl ?? "/" });
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.7a12 12 0 0 1 0-7.4V15H5.8a20 20 0 0 0 0 18Z"/><path fill="#EA4335" d="M24 11.9c3 0 5.7 1 7.8 3.1l5.9-5.9C34.1 5.8 29.5 4 24 4A20 20 0 0 0 5.8 15l6.8 5.3c1.6-4.8 6.1-8.4 11.4-8.4Z"/></svg>
        {redirecting ? "Yönlendiriliyor…" : "Google ile devam et"}
      </button>
      <p className="auth-google-terms">
        Google ile devam edersen <Link href="/terms" className="auth-link">Kullanım Şartları&apos;nı</Link> kabul etmiş olursun.
      </p>
      <div className="auth-ayrac"><span />veya<span /></div>
    </div>
  );
}
