// POST /api/scanner/heartbeat gövdesi (route dosyası yalnız HTTP işleyicisi dışa açabilir, o yüzden burada).
import { z } from "zod";

/** Sürüm + (isteğe bağlı) Chrome zamanlayıcıları kısılıyor mu. Eski eklentiler throttled göndermez. */
export const HeartbeatBody = z.object({
  version: z.string().max(20).nullish(),
  throttled: z.boolean().nullish(),
});
