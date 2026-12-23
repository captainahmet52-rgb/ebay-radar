"use client";

import { EtsyReady } from "@/components/etsy/shared";
import { RadarView } from "@/components/etsy/radar/radar-view";

export default function EtsyRadarPage() {
  return <EtsyReady>{() => <RadarView />}</EtsyReady>;
}
