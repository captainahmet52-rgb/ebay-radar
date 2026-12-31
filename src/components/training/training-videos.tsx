"use client";

import { useEffect, useState } from "react";
import { PlayCircle, Loader2 } from "lucide-react";
import { TRAINING_PLATFORMS, videosForPanel, youtubeEmbedUrl, isSiteVideo, videoThumbUrl, type TrainingPanel, type TrainingPlatform } from "@/lib/training-videos";
import { cn } from "@/lib/utils";

interface Video {
  id: string;
  title: string;
  description: string | null;
  youtubeId: string;
  platform: TrainingPlatform;
}

/** Kapak görseli; tıklanınca site videosu veya YouTube oynatıcısı yüklenir. */
function VideoCard({ v }: { v: Video }) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="ln-video-kart rounded-xl border border-white/10 bg-white/[0.03] overflow-hidden">
      <div className="relative aspect-video bg-black">
        {playing && isSiteVideo(v.youtubeId) ? (
          <video src={v.youtubeId} poster={videoThumbUrl(v.youtubeId)} controls autoPlay playsInline controlsList="nodownload" title={v.title} className="absolute inset-0 w-full h-full" />
        ) : playing ? (
          <iframe
            src={youtubeEmbedUrl(v.youtubeId)}
            title={v.title}
            className="absolute inset-0 w-full h-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : (
          <button onClick={() => setPlaying(true)} className="group absolute inset-0 w-full h-full" aria-label={`${v.title} videosunu oynat`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={videoThumbUrl(v.youtubeId)} alt="" loading="lazy" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition" />
            <PlayCircle className="absolute inset-0 m-auto w-14 h-14 text-white drop-shadow-lg group-hover:scale-110 transition" />
          </button>
        )}
      </div>
      <div className="p-4">
        <p className="font-semibold text-sm">{v.title}</p>
        {v.description && <p className="text-xs text-slate-400 mt-1 leading-relaxed whitespace-pre-wrap">{v.description}</p>}
      </div>
    </div>
  );
}

export function TrainingVideos({ panel }: { panel: TrainingPanel }) {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [error, setError] = useState("");
  const [platform, setPlatform] = useState<TrainingPlatform | "all">("all");

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/training-videos", { cache: "no-store" }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { items?: Video[]; error?: string } | null;
      if (!res?.ok || !body?.items) return setError(body?.error ?? "Videolar yüklenemedi");
      setVideos(videosForPanel(body.items, panel));
    })();
  }, [panel]);

  if (error) return <p className="text-sm text-red-400">{error}</p>;
  if (!videos) return <Loader2 className="w-6 h-6 animate-spin text-slate-400" />;
  if (videos.length === 0) return <p className="text-sm text-slate-400">Eğitim videoları çok yakında burada.</p>;

  const count = (k: TrainingPlatform) => videos.filter((v) => v.platform === k).length;
  const shown = platform === "all" ? videos : videos.filter((v) => v.platform === platform);
  const tabs = [{ key: "all" as const, label: "Tümü", n: videos.length }, ...TRAINING_PLATFORMS.map((p) => ({ ...p, n: count(p.key) }))];
  const sectionCount = TRAINING_PLATFORMS.filter((p) => count(p.key) > 0).length;

  return (
    <div>
      {sectionCount > 1 && (
        <div className="flex flex-wrap gap-2 mb-5">
          {tabs.filter((t) => t.n > 0).map((t) => (
            <button
              key={t.key}
              onClick={() => setPlatform(t.key)}
              className={cn(
                "text-xs px-3 py-1.5 rounded-full border",
                platform === t.key ? "border-sky-400 text-sky-300 bg-sky-400/10" : "border-white/10 text-slate-400 hover:text-white"
              )}
            >
              {t.label} ({t.n})
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{shown.map((v) => <VideoCard key={v.id} v={v} />)}</div>
    </div>
  );
}
