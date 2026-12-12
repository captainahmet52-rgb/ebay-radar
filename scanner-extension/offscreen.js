// Amazon doğrulama sayfasında RDP'den bağlanan insanın dikkatini çekmek için kısa bip.
// Service worker ses çalamaz; ekran dışı belge (AUDIO_PLAYBACK) kullanıcı etkileşimi olmadan çalabilir.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "OFFSCREEN_BEEP") return;
  try {
    const ctx = new AudioContext();
    const start = ctx.currentTime;
    // 3 kısa bip: 880 Hz
    [0, 0.35, 0.7].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.4, start + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + offset);
      osc.stop(start + offset + 0.3);
    });
    setTimeout(() => ctx.close().catch(() => {}), 2000);
  } catch (e) { /* ses çalınamadı — önemsiz */ }
  sendResponse({ ok: true });
});
