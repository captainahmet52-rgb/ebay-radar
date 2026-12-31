"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Mail, Lock, AlertCircle, CheckCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { GoogleButton } from "@/components/auth/google-button";

function PasswordStrength({ password }: { password: string }) {
  const getStrength = (pwd: string): { label: string; score: number; color: string } => {
    let score = 0;
    if (pwd.length >= 8)            score++;
    if (/[A-Z]/.test(pwd))          score++;
    if (/[0-9]/.test(pwd))          score++;
    if (/[^A-Za-z0-9]/.test(pwd))   score++;

    if (score <= 1) return { label: "Zayıf",   score, color: "bg-red-500"    };
    if (score === 2) return { label: "Orta",    score, color: "bg-amber-500"  };
    if (score === 3) return { label: "İyi",     score, color: "bg-blue-500"   };
    return              { label: "Güçlü",       score, color: "bg-emerald-500" };
  };

  if (!password) return null;
  const { label, score, color } = getStrength(password);

  return (
    <div className="space-y-1.5">
      <div className="flex gap-1">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-all duration-300",
              i < score ? color : "bg-[#DDD6EE]"
            )}
          />
        ))}
      </div>
      <p className={cn("text-xs", score <= 1 ? "text-red-700" : score === 2 ? "text-amber-700" : score === 3 ? "text-blue-700" : "text-emerald-700")}>
        Şifre gücü: {label}
      </p>
    </div>
  );
}

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cb = params.get("callbackUrl");
    if (cb && cb.startsWith("/")) setCallbackUrl(cb);
    const ref = params.get("ref");
    if (ref) setReferralCode(ref.trim().toUpperCase());
  }, []);

  const loginHref = callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Şifreler eşleşmiyor.");
      return;
    }
    if (password.length < 8) {
      setError("Şifre en az 8 karakter olmalıdır.");
      return;
    }
    if (!acceptedTerms) {
      setError("Devam etmek için Kullanım Şartları'nı kabul etmelisin.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, referralCode: referralCode ?? undefined }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Kayıt başarısız");

      setSuccess(true);
      // Kayıt sonrası OTOMATİK giriş yap, sonra geldiğin bota / ana sayfaya dön (tekrar login yok)
      const signInResult = await signIn("credentials", { email, password, redirect: false });
      setTimeout(() => {
        if (signInResult?.error) router.push(loginHref); // oto-giriş olmazsa login'e düş
        else router.push(callbackUrl ?? "/");
      }, 1200);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Bir hata oluştu");
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="auth-card"
    >
      <div className="auth-head">
        <h1>Hesap Oluştur</h1>
        <p>Ücretsiz başla, istediğin zaman yükselt</p>
      </div>

      {referralCode && !success && (
        <div className="auth-ok">
          🎁 Davetle geldin — kayıt olunca <span className="font-semibold">+7 gün bonus</span> kazanırsın!
        </div>
      )}

      {success ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-3 py-8 text-center"
        >
          <CheckCircle className="h-12 w-12 auth-ok-icon" />
          <p className="auth-success-title">Hesabınız oluşturuldu!</p>
          <p className="auth-success-sub">Giriş sayfasına yönlendiriliyorsunuz...</p>
        </motion.div>
      ) : (
        <>
          <GoogleButton callbackUrl={callbackUrl} referralCode={referralCode} />
          <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="E-posta"
            type="email"
            placeholder="ornek@mail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail className="h-4 w-4" />}
            required
          />
          <div className="space-y-2">
            <Input
              label="Şifre"
              type="password"
              placeholder="En az 8 karakter"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              icon={<Lock className="h-4 w-4" />}
              required
            />
            <PasswordStrength password={password} />
          </div>
          <Input
            label="Şifre Tekrar"
            type="password"
            placeholder="Şifrenizi tekrar girin"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            icon={<Lock className="h-4 w-4" />}
            error={confirmPassword && confirmPassword !== password ? "Şifreler eşleşmiyor" : undefined}
            required
          />

          <label className="auth-check">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
            />
            <span>
              {/* KVKK: aydınlatma metni kabul edilmez, onay kutusundan ayrı gösterilir. */}
              <Link href="/terms" target="_blank" className="auth-link">
                Kullanım Şartları
              </Link>
              &apos;nı kabul ediyorum.
            </span>
          </label>

          <p className="auth-foot">
            Kişisel verilerinin nasıl işlendiği:{" "}
            <Link href="/privacy" target="_blank" className="auth-link">
              KVKK Aydınlatma Metni
            </Link>
          </p>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="auth-alert" role="alert"
            >
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              {error}
            </motion.div>
          )}

          <Button type="submit" loading={loading} className="w-full justify-center" size="lg">
            Kayıt Ol — Ücretsiz
          </Button>
          </form>
        </>
      )}

      <p className="auth-foot">
        Zaten hesabın var mı?{" "}
        <Link href={loginHref} className="auth-link">
          Giriş yap
        </Link>
      </p>
    </motion.div>
  );
}
