export default function Loading() {
  return (
    <div className="min-h-screen bg-[#F6F4FB] flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 motion-safe:animate-pulse" />
        <p className="text-[#5B5379] text-sm">Yükleniyor...</p>
      </div>
    </div>
  );
}
