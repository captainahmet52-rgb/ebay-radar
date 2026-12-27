"use client";

import { PageHeader } from "@/components/etsy/shared";
import { TrainingVideos } from "@/components/training/training-videos";

export default function EtsyTrainingPage() {
  return (
    <div className="ln-etsy ln-video max-w-6xl">
      <PageHeader title="Eğitim Videoları" subtitle="Etsy mağazanı kurmaktan sipariş göndermeye kadar her adımın videosu." />
      <TrainingVideos initialPlatform="etsy" />
    </div>
  );
}
