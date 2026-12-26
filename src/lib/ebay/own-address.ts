import { createHash } from "node:crypto";
import { z } from "zod";
import { buildLocation, policyProfileFor } from "@/lib/ebay/policy-defaults";

export interface OwnAddress {
  addressLine1?: string;
  city: string;
  stateOrProvince: string;
  postalCode: string;
  country: string;
}

const clean = (max: number, required = true) => z.string().trim().max(max).refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "Kontrol karakteri kullanılamaz").refine((v) => !required || v.length > 0, "Bu alan zorunlu");

export function ownAddressSchema(marketplace: string) {
  const country = ({ EBAY_US: "US", EBAY_GB: "GB", EBAY_AU: "AU", EBAY_DE: "DE" } as Record<string, string>)[marketplace];
  if (!country) throw new Error(`Desteklenmeyen eBay pazarı: ${marketplace}`);
  return z.object({
    addressLine1: clean(100, false).optional(),
    city: clean(80),
    stateOrProvince: clean(80, country === "US" || country === "AU").transform((v) => country === "US" ? v.toUpperCase() : v),
    postalCode: clean(20),
  }).superRefine((v, ctx) => {
    if (country === "US" && !/^[A-Z]{2}$/.test(v.stateOrProvince)) ctx.addIssue({ code: "custom", path: ["stateOrProvince"], message: "ABD eyaleti iki harf olmalı" });
    const valid = country === "US" ? /^\d{5}(?:-\d{4})?$/.test(v.postalCode)
      : country === "GB" ? /^(?:GIR 0AA|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})$/i.test(v.postalCode)
      : country === "AU" ? /^\d{4}$/.test(v.postalCode)
      : /^\d{5}$/.test(v.postalCode);
    if (!valid) ctx.addIssue({ code: "custom", path: ["postalCode"], message: "Posta kodu geçersiz" });
  }).transform((v): OwnAddress => ({ ...v, country }));
}

export function ownLocationKey(address: OwnAddress): string {
  const normalized = [address.addressLine1 ?? "", address.city, address.stateOrProvince, address.postalCode, address.country]
    .map((part) => part.trim().toLocaleUpperCase("en-US")).join("|");
  return `LEAN-OWN-${createHash("sha256").update(normalized).digest("hex").slice(0, 12)}`;
}

export function buildOwnLocation(address: OwnAddress) {
  const profile = policyProfileFor(({ US: "EBAY_US", GB: "EBAY_GB", AU: "EBAY_AU", DE: "EBAY_DE" } as Record<string, string>)[address.country]);
  return {
    ...buildLocation(profile),
    location: { address: { ...(address.addressLine1 ? { addressLine1: address.addressLine1 } : {}), city: address.city, ...(address.stateOrProvince ? { stateOrProvince: address.stateOrProvince } : {}), postalCode: address.postalCode, country: address.country } },
    name: "Lean Automation Own Address",
  };
}
