// Amazon doğrulama sayfası tespiti (SAF — DOM yok, sadece okunmuş bir özet alır).
//
// SENKRON TUT: scanner-extension/lean-shared.js içindeki `classifyVerification` bu dosyadaki
// `detectVerificationKind` ile AYNI mantığı taşır (eklenti düz tarayıcı betiği, buradan import edemez).
// Birini değiştirirsen diğerini de değiştir; tests/scanner-captcha-detect.test.ts iki dosyanın
// düzenli ifadelerinin aynı olduğunu kontrol eder.
//
// SERT KURAL: eklenti doğrulama sayfasında yalnız OKUR/BİLDİRİR; hiçbir düğmeye basmaz, çözmez.

/** Sayfa metninde "insan musun" doğrulaması isteyen kalıplar (yeni AWS WAF sayfası + eski sayfa). */
export const HUMAN_TEXT_RE_SOURCE =
  "confirm you are (a )?human|verify you are human|i am human|are you a robot|enter the characters you see";
/** "Alışverişe devam et" tek düğmeli ara sayfa. */
export const CONTINUE_TEXT_RE_SOURCE = "click the button below to continue shopping";

const HUMAN_TEXT_RE = new RegExp(HUMAN_TEXT_RE_SOURCE, "i");
const CONTINUE_TEXT_RE = new RegExp(CONTINUE_TEXT_RE_SOURCE, "i");

/** İnsan-metni kuralı yalnız kısa/boş sayfalarda geçerli (ürün yorumlarında geçen cümleler yanıltmasın). */
export const HUMAN_TEXT_MAX_LEN = 4000;
export const CONTINUE_TEXT_MAX_LEN = 2000;

export interface PageSnapshot {
  /** Eski doğrulama formu: validateCaptcha formu ya da #captchacharacters. */
  oldCaptcha: boolean;
  /** Normal Amazon arama kutusu (#twotabsearchtextbox). */
  hasSearchBox: boolean;
  /** Gerçek içerik: ürün sayfası (#productTitle, #dp, #ppd) ya da arama sonucu (#search) / normal üst menü. */
  hasMainContent: boolean;
  /** İçinde "captcha" / "awswaf" geçen öğe: #captcha-container, [id*=captcha], [class*=awswaf] ... */
  captchaElement: boolean;
  /** src'sinde "awswaf" ya da "captcha" geçen iframe / script. */
  wafSource: boolean;
  /** window.AwsWafCaptcha / AwsWafIntegration (içerik betiğinin izole dünyasında genelde görünmez; varsa sayılır). */
  wafGlobal: boolean;
  /** Sayfa metni (başı yeterli). */
  text: string;
}

export type VerificationKind = "captcha" | "continue" | null;

export function detectVerificationKind(s: PageSnapshot): VerificationKind {
  if (s.oldCaptcha) return "captcha";
  // Gerçek Amazon içeriği varken kelime/öğe adına bakarak "doğrulama" deme (yanlış alarm)
  if (s.hasMainContent) return null;
  if (s.captchaElement || s.wafSource || s.wafGlobal) return "captcha";
  const text = s.text || "";
  if (!s.hasSearchBox && text.length < HUMAN_TEXT_MAX_LEN && HUMAN_TEXT_RE.test(text)) return "captcha";
  if (text.length < CONTINUE_TEXT_MAX_LEN && CONTINUE_TEXT_RE.test(text)) return "continue";
  return null;
}
