import { TrainingVideos } from "@/components/training/training-videos";

export const metadata = { title: "Eğitim Videoları — Lean Automation" };

export default function TrainingPage() {
  return (
    <div className="ln-page ln-genis ln-okur">
      <div className="ln-bas">
        <h1>Eğitim Videoları</h1>
        <p>Sistemi adım adım öğren: mağaza bağlama, ürün yükleme, sipariş ve kargo.</p>
      </div>
      <TrainingVideos initialPlatform="all" />
    </div>
  );
}
