"use client";

import { useState } from "react";
import useSWR from "swr";
import { motion } from "framer-motion";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Gift, Copy, Check, Users, CalendarPlus, Share2, Ticket } from "lucide-react";

interface ReferralData {
  code: string;
  link: string;
  referralCount: number;
  rewardDays: number;
  rewardPerInvite: number;
}

const fetcher = (url: string) => fetch(url).then((r) => r.json()) as Promise<ReferralData>;

export default function ReferralPage() {
  const { data, mutate } = useSWR<ReferralData>("/api/referral", fetcher);
  const [copied, setCopied] = useState(false);
  const [coupon, setCoupon] = useState("");
  const [couponMsg, setCouponMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [redeeming, setRedeeming] = useState(false);

  const link = data?.link ?? "";
  const reward = data?.rewardPerInvite ?? 7;

  async function redeemCoupon() {
    if (!coupon.trim()) return;
    setRedeeming(true);
    setCouponMsg(null);
    try {
      const res = await fetch("/api/coupons/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: coupon.trim() }),
      });
      const j = await res.json();
      if (res.ok) {
        setCouponMsg({ ok: true, text: `+${j.rewardDays} gün eklendi! 🎉` });
        setCoupon("");
        mutate();
      } else {
        setCouponMsg({ ok: false, text: j.error ?? "Kupon kullanılamadı." });
      }
    } catch {
      setCouponMsg({ ok: false, text: "Bir hata oluştu." });
    } finally {
      setRedeeming(false);
    }
  }

  async function copy() {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    if (!link) return;
    const text = `Lean Automation ile eBay mağazanı otomatikleştir! Bu linkle kayıt ol, ikimiz de ${reward} gün bedava kazanalım: ${link}`;
    if (navigator.share) {
      try { await navigator.share({ title: "Lean Automation", text, url: link }); } catch { /* iptal */ }
    } else {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="ln-page ln-dorta"
    >
      <div className="ln-bas">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Gift className="h-6 w-6 text-violet-400" /> Arkadaşını Davet Et
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Davet linkinle kayıt olan her kişi için <strong>ikiniz de {reward} gün bedava</strong> kazanırsınız.
        </p>
      </div>

      {/* Davet linki */}
      <Card className="ln-renk ln-z1 ln-vitrin">
        {data?.code && (
          <div>
            <p className="text-sm font-bold">Davet kodun</p>
            <p className="ln-kod mt-1">{data.code}</p>
          </div>
        )}
        <label htmlFor="davet-link" className="text-sm font-bold">Davet Linkin</label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input id="davet-link" readOnly value={link} className="flex-1 font-mono" onFocus={(e) => e.target.select()} />
          <Button onClick={copy} variant="secondary">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Kopyalandı" : "Kopyala"}
          </Button>
        </div>
        <Button onClick={share} variant="secondary" className="w-full">
          <Share2 className="h-4 w-4" /> Paylaş
        </Button>
      </Card>

      {/* İstatistik kartları */}
      <div className="ln-bloklar">
        <Card className="ln-renk ln-z5">
          <div className="flex items-center gap-2"><Users className="h-4 w-4" /> Davet Ettiğin</div>
          <p className="ln-buyuk">{data?.referralCount ?? 0}</p>
          <p className="text-[13px] mt-1">kişi kayıt oldu</p>
        </Card>
        <Card className="ln-renk ln-z3">
          <div className="flex items-center gap-2"><CalendarPlus className="h-4 w-4" /> Bonus Bakiye</div>
          <p className="ln-buyuk">{data?.rewardDays ?? 0}</p>
          <p className="text-[13px] mt-1">gün — sonraki mağaza denemende kullanılır</p>
        </Card>
      </div>

      {/* Kupon kodu */}
      <Card className="p-4 sm:p-5 space-y-3">
        <p className="text-sm font-medium text-slate-300 flex items-center gap-2">
          <Ticket className="h-4 w-4 text-violet-400" /> Kupon Kodun Var mı?
        </p>
        <div className="flex gap-2">
          <input
            value={coupon}
            onChange={(e) => setCoupon(e.target.value.toUpperCase())}
            placeholder="ÖRN: ILK50"
            className="flex-1 min-w-0 bg-slate-800/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-sm text-white font-mono uppercase focus:outline-none focus:ring-2 focus:ring-violet-500/50"
          />
          <Button onClick={redeemCoupon} loading={redeeming} disabled={!coupon.trim()}>
            Kullan
          </Button>
        </div>
        {couponMsg && (
          <p className={`text-xs ${couponMsg.ok ? "text-emerald-400" : "text-red-400"}`}>{couponMsg.text}</p>
        )}
      </Card>

      {/* Nasıl çalışır */}
      <Card className="p-4 sm:p-5">
        <p className="text-sm font-medium text-white mb-3">Nasıl çalışır?</p>
        <ol className="space-y-2 text-sm text-slate-400">
          <li className="flex gap-2"><span className="text-violet-400 font-bold">1.</span> Linkini arkadaşınla paylaş.</li>
          <li className="flex gap-2"><span className="text-violet-400 font-bold">2.</span> Arkadaşın bu linkle kayıt olur — başlangıçta +{reward} gün bonus alır.</li>
          <li className="flex gap-2"><span className="text-violet-400 font-bold">3.</span> Sen de +{reward} gün kazanırsın; bonus, yeni mağaza bağladığında denemene eklenir.</li>
        </ol>
      </Card>
    </motion.div>
  );
}
