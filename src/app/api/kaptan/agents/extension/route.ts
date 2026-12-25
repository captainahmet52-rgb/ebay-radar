// GET /api/kaptan/agents/extension — tarama eklentisi (scanner-extension/ klasörü).
//   ?info=1 → { version, downloadable }  (panel butonu için)
//   ?ext=erank → eRank kelime eklentisi (erank-extension/).
//   (yoksa)  → klasörü zip olarak indirir (harici paket gerekmez; saklamalı basit zip yazıcı).
// Klasör sunucuda yoksa (ör. Docker imajına kopyalanmamışsa) downloadable=false döner; panel kurulum rehberine yönlendirir.
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { NextResponse } from "next/server";
import { requireKaptan } from "@/lib/kaptan/access";

const EXTENSIONS = { scanner: ["scanner-extension", "lean-tarama-eklentisi"], erank: ["erank-extension", "lean-erank-kelime"] } as const;
const MAX_FILES = 100;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

async function collect(dir: string, prefix = "", out: ZipEntry[] = [], total = { bytes: 0 }): Promise<ZipEntry[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      await collect(full, rel, out, total);
    } else if (e.isFile()) {
      const size = (await stat(full)).size;
      total.bytes += size;
      if (out.length >= MAX_FILES || total.bytes > MAX_TOTAL_BYTES) throw new Error("Eklenti klasörü beklenenden büyük");
      out.push({ name: rel, data: await readFile(full) });
    }
  }
  return out;
}

function buildZip(folder: string, entries: ZipEntry[], now: Date): Buffer {
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(`${folder}/${name}`, "utf8");
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 dosya adı
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

async function readVersion(dir: string): Promise<string | null> {
  try {
    const m = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as { version?: unknown };
    return typeof m.version === "string" ? m.version.slice(0, 20) : null;
  } catch {
    return null;
  }
}

export const GET = requireKaptan(async (req) => {
  const [folder, fileName] = EXTENSIONS[req.nextUrl.searchParams.get("ext") === "erank" ? "erank" : "scanner"];
  const dir = path.join(process.cwd(), folder);
  const version = await readVersion(dir);
  if (req.nextUrl.searchParams.get("info")) return NextResponse.json({ version, downloadable: version !== null });
  if (version === null) return NextResponse.json({ error: "Eklenti dosyaları bu sunucuda yok — kurulum rehberine bak." }, { status: 404 });
  try {
    const zip = buildZip(folder, await collect(dir), new Date());
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${fileName}-v${version.replace(/[^0-9A-Za-z.-]/g, "")}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Zip hazırlanamadı" }, { status: 500 });
  }
});
