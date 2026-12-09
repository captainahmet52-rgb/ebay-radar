import { TrainingVideos } from "@/components/training/training-videos";

export const metadata = { title: "Eğitim Videoları — Lean Automation" };

export default function TrainingPage() {
  return (
    <div className="max-w-6xl">
      <h1 className="text-xl font-bold mb-1">Eğitim Videoları</h1>
      <p className="text-sm text-slate-400 mb-6">Sistemi adım adım öğren: mağaza bağlama, ürün yükleme, sipariş ve kargo.</p>
      <TrainingVideos initialPlatform="all" />
    </div>
  );
}
