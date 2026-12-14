import type { Metadata } from "next";
import { LandingPageView } from "@/components/marketing/landing-page-view";
import { SHOPIFY_LANDING } from "@/content/landing";
import { buildPageMetadata } from "@/lib/seo";

const page = SHOPIFY_LANDING;

export const metadata: Metadata = buildPageMetadata({
  path: page.path,
  title: page.metaTitle,
  description: page.metaDescription,
});

export default function Page() {
  return <LandingPageView page={page} />;
}
