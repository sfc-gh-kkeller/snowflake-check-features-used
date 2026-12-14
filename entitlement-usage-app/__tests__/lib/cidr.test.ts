import { describe, expect, it } from 'vitest';
import { entryMatches, ipv4ToInt, parseRange } from '../../lib/cidr';

describe('ipv4ToInt', () => {
  it('converts dotted quads and rejects malformed input', () => {
    expect(ipv4ToInt('0.0.1.0')).toBe(256);
    expect(ipv4ToInt('256.0.0.1')).toBeNull();
    expect(ipv4ToInt('10.0.0')).toBeNull();
    expect(ipv4ToInt('2001:db8::1')).toBeNull();
  });
});

describe('parseRange', () => {
  it('treats a bare address as /32 and aligns CIDR blocks', () => {
    expect(parseRange('10.0.0.5')).toEqual({ start: ipv4ToInt('10.0.0.5'), end: ipv4ToInt('10.0.0.5') });
    const r = parseRange('199.116.150.146/29')!;
    expect(r.end - r.start).toBe(7);
    expect(r.start).toBe(ipv4ToInt('199.116.150.144'));
  });
  it('rejects bad prefixes', () => {
    expect(parseRange('10.0.0.0/33')).toBeNull();
  });
});

describe('entryMatches', () => {
  it('matches exact addresses and CIDR members only', () => {
    expect(entryMatches('52.7.249.136', '52.7.249.136')).toBe(true);
    expect(entryMatches('52.7.249.136', '52.7.249.137')).toBe(false);
    expect(entryMatches('199.116.150.146/29', '199.116.150.150')).toBe(true);
    expect(entryMatches('199.116.150.146/29', '199.116.150.152')).toBe(false);
  });
});
