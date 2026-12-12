// Tarama eklentisi canlılığı (saf — DB yok). Eklenti ~2 dk'da bir nabız atar (heartbeat);
// son nabza göre "çalışıyor / gecikti / kapalı" ayrılır. Durum (CAPTCHA, dinlenme, durduruldu) önceliklidir.

export type AgentLiveness = "working" | "late" | "down" | "resting" | "captcha" | "disabled" | "never";

/** Bu süreden yeni nabız → çalışıyor. */
export const WORKING_MS = 5 * 60_000;
/** Bu süreden yeni (ama WORKING_MS'den eski) nabız → gecikti; daha eskisi → kapalı. */
export const LATE_MS = 30 * 60_000;

export interface LivenessInput {
  status: string;
  lastSeenAt: Date | null;
  restUntil: Date | null;
}

export function agentLiveness(a: LivenessInput, now: Date): AgentLiveness {
  if (a.status === "disabled") return "disabled";
  if (a.status === "captcha") return "captcha";
  if (a.status === "resting" && a.restUntil && a.restUntil.getTime() > now.getTime()) return "resting";
  if (!a.lastSeenAt) return "never";
  const age = now.getTime() - a.lastSeenAt.getTime();
  if (age < WORKING_MS) return "working";
  if (age <= LATE_MS) return "late";
  return "down";
}

/** İş yapabilen sayılan durumlar (dinlenen eklenti de "açık" sayılır: 30 dk sonra kendisi döner). */
export function isActiveLiveness(l: AgentLiveness): boolean {
  return l === "working" || l === "late" || l === "resting";
}

/** "şimdi", "6 dk önce", "2 sa önce", "3 gün önce". */
export function agoText(lastSeenAt: Date | null, now: Date): string {
  if (!lastSeenAt) return "hiç";
  const min = Math.max(0, Math.floor((now.getTime() - lastSeenAt.getTime()) / 60_000));
  if (min < 1) return "şimdi";
  if (min < 60) return `${min} dk önce`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} sa önce`;
  return `${Math.floor(hours / 24)} gün önce`;
}

/** Kart üstündeki kısa durum metni. */
export function livenessText(l: AgentLiveness, lastSeenAt: Date | null, now: Date): string {
  switch (l) {
    case "working":
      return `Çalışıyor · ${agoText(lastSeenAt, now)}`;
    case "late":
      return `Gecikti · ${agoText(lastSeenAt, now)}`;
    case "down":
      return `Kapalı · ${agoText(lastSeenAt, now)}`;
    case "resting":
      return "Dinleniyor";
    case "captcha":
      return "CAPTCHA";
    case "disabled":
      return "Durduruldu";
    default:
      return "Henüz bağlanmadı";
  }
}

/** "Çalışıyor mu? Kontrol et" cevabı — insanın ne yapacağını söyler. */
export function livenessReason(l: AgentLiveness, lastSeenAt: Date | null, now: Date): string {
  switch (l) {
    case "working":
      return "Çalışıyor — eklenti az önce haber verdi.";
    case "late":
      return `Haber geç geliyor (son haber ${agoText(lastSeenAt, now)}). Eklenti 2 dakikada bir haber verir; internet ya da Chrome yavaşlamış olabilir. Birkaç dakika bekle, düzelmezse VDS'e bak.`;
    case "down":
      return `Kapalı görünüyor (son haber ${agoText(lastSeenAt, now)}). VDS'e uzak masaüstüyle bağlan: Chrome açık mı, Amazon sekmesi duruyor mu, eklentide "Başlat"a basılı mı bak.`;
    case "resting":
      return "Dinleniyor — Amazon doğrulama istedi, 30 dakika bekleyip kendisi devam eder. Hemen devam etsin istersen VDS'e bağlanıp doğrulamayı elle geç.";
    case "captcha":
      return "CAPTCHA'da durdu — VDS'e uzak masaüstüyle (RDP) bağlanıp Amazon doğrulamasını ELLE geç, sonra kartta \"Çözdüm, devam\" de.";
    case "disabled":
      return "Durdurulmuş — kartta \"Devam\" diyerek açabilirsin.";
    default:
      return "Henüz hiç bağlanmadı — anahtarı eklentiye girdin mi, \"Kaydet ve bağlantıyı test et\" ve \"Başlat\"a bastın mı?";
  }
}
