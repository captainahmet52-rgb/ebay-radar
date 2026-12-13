// Partner bildirim tercihleri (User.partnerNotifyPrefs Json). Varsayılan: hepsi AÇIK; yalnız açıkça false ise kapalı.

export const PARTNER_PREF_KEYS = ["newCustomer", "commission", "payout", "reminder", "coach"] as const;
export type PartnerPrefKey = (typeof PARTNER_PREF_KEYS)[number];

export function isPrefEnabled(prefs: unknown, key: PartnerPrefKey): boolean {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return true;
  return (prefs as Record<string, unknown>)[key] !== false;
}
