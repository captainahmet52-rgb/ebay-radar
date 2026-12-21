/** Tanıtım videosu: Türkçe sesli anlatım olduğu için otomatik oynatma yok; kontroller ve poster var. */
export function VideoSection() {
  return (
    <section className="sec video-sec" id="video" aria-labelledby="v-h">
      <div className="wrap">
        <div className="sec-head">
          <span className="eyebrow">Tanıtım videosu</span>
          <h2 id="v-h">Sistemi iş başında izle</h2>
          <p>49 saniyelik, Türkçe sesli anlatımlı tanıtım. Ses için oynat düğmesine bas.</p>
        </div>
        <div className="video-frame">
          <video
            src="/videos/tanitim.mp4"
            poster="/videos/tanitim-poster.jpg"
            controls
            preload="metadata"
            playsInline
            aria-label="Lean Automation tanıtım videosu, Türkçe sesli anlatım"
          >
            Tarayıcın videoyu oynatamıyor. <a href="/videos/tanitim.mp4">Videoyu indir</a>.
          </video>
        </div>
      </div>
    </section>
  );
}
