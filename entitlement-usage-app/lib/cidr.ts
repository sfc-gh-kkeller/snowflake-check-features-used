/** IPv4 helpers for allow-list matching. Non-IPv4 entries are compared as exact strings. */

export function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

/** Parse "a.b.c.d" or "a.b.c.d/len" into an inclusive [start, end] range. */
export function parseRange(entry: string): { start: number; end: number } | null {
  const [addr, len] = entry.trim().split('/');
  const base = ipv4ToInt(addr);
  if (base === null) return null;
  const prefix = len === undefined ? 32 : Number(len);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const size = 2 ** (32 - prefix);
  const start = Math.floor(base / size) * size;
  return { start, end: start + size - 1 };
}

/** True when the address falls inside the allow-list entry (IPv4 range or exact match). */
export function entryMatches(entry: string, ip: string): boolean {
  const range = parseRange(entry);
  const value = ipv4ToInt(ip);
  if (range && value !== null) return value >= range.start && value <= range.end;
  return entry.trim() === ip.trim();
}
