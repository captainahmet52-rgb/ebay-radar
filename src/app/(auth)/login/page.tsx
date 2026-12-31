"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Mail, Lock, AlertCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { openSupportChat } from "@/lib/open-support-chat";
import { GoogleButton } from "@/components/auth/google-button";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    const cb = new URLSearchParams(window.location.search).get("callbackUrl");
    if (cb && cb.startsWith("/")) setCallbackUrl(cb);
    const params = new URLSearchParams(window.location.search);
    const googleError = params.get("hata") ?? params.get("error");
    if (googleError) setError(googleError === "google-kayitli"
      ? "Bu e-postayla zaten bir hesabın var. E-posta ve şifrenle giriş yap."
      : googleError === "google-eposta" ? "Google hesabının e-postası doğrulanmamış." : "Google ile giriş olmadı. Tekrar dene.");
  }, []);

  const registerHref = callbackUrl ? `/register?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/register";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    setLoading(false);

    if (result?.error) {
      setError("E-posta veya şifre hatalı. Lütfen tekrar deneyin.");
    } else {
      // Hangi bottan gelindiyse oraya dön; yoksa bot seçim ekranı (ana sayfa)
      router.push(callbackUrl ?? "/");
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
        <h1>Giriş Yap</h1>
        <p>Hesabınıza erişin</p>
      </div>

      <GoogleButton callbackUrl={callbackUrl} />
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <Input
          label="E-posta"
          type="email"
          placeholder="ornek@mail.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          icon={<Mail className="h-4 w-4" />}
          required
        />
        <div className="space-y-1.5">
          <Input
            label="Şifre"
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            icon={<Lock className="h-4 w-4" />}
            required
          />
          <button
            type="button"
            onClick={openSupportChat}
            className="auth-link auth-link-btn"
          >
            Şifremi unuttum
          </button>
        </div>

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
          Giriş Yap
        </Button>
      </form>

      <p className="auth-foot">
        Hesabın yok mu?{" "}
        <Link href={registerHref} className="auth-link">
          Kayıt ol
        </Link>
      </p>
    </motion.div>
  );
}
