// Cloudflare IPv4 ranges: https://www.cloudflare.com/ips-v4
const CLOUDFLARE_IPV4_CIDRS = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];

function parseIpv4(ip: string): number | null {
  const octets = ip.split(".");
  if (octets.length !== 4) return null;
  let value = 0;
  for (const octet of octets) {
    if (!/^\d{1,3}$/.test(octet)) return null;
    const byte = Number(octet);
    if (byte > 255) return null;
    value = (value * 256 + byte) >>> 0;
  }
  return value;
}

export function isCloudflareIp(ip: string): boolean {
  const normalized = ip.trim().replace(/^::ffff:/i, "");
  const address = parseIpv4(normalized);
  if (address === null) return false;

  return CLOUDFLARE_IPV4_CIDRS.some((cidr) => {
    const [networkIp, prefixText] = cidr.split("/");
    const network = parseIpv4(networkIp);
    const prefix = Number(prefixText);
    if (network === null) return false;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (address & mask) >>> 0 === (network & mask) >>> 0;
  });
}
