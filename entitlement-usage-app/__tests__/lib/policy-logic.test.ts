import { describe, expect, it } from 'vitest';
import { buildPolicyScript, classifyEntries, isInternal, parseAllowList, seenNotAllowed, type Activity } from '../../lib/policy-logic';

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const act = (ip: string, days: number | null, logins = 1, requests = 0): Activity => ({
  CLIENT_IP: ip,
  LAST_SEEN: days === null ? null : daysAgo(days),
  DAYS_SINCE_SEEN: days,
  LOGINS_LOOKBACK: logins,
  REQUESTS_30D: requests,
});

describe('parseAllowList', () => {
  it('splits and trims a comma list', () => {
    expect(parseAllowList(' 1.2.3.4 ,5.6.7.8/29, ')).toEqual(['1.2.3.4', '5.6.7.8/29']);
    expect(parseAllowList(null)).toEqual([]);
    expect(parseAllowList('1.1.1.1,2.2.2.2,1.1.1.1')).toEqual(['1.1.1.1', '2.2.2.2']);
  });
});

describe('isInternal', () => {
  it('flags RFC 1918 and 0.0.0.0', () => {
    expect(isInternal('10.1.2.3')).toBe(true);
    expect(isInternal('172.20.0.1')).toBe(true);
    expect(isInternal('172.32.0.1')).toBe(false);
    expect(isInternal('192.168.9.9/32')).toBe(true);
    expect(isInternal('0.0.0.0')).toBe(true);
    expect(isInternal('52.7.249.136')).toBe(false);
  });
});

describe('classifyEntries', () => {
  const entries = ['1.1.1.1', '2.2.2.2', '3.3.3.0/29'];
  const activity = [act('1.1.1.1', 2, 5, 10), act('2.2.2.2', 45, 1, 0), act('3.3.3.5', 1, 0, 3)];
  it('counts activity older than 30 days as seen but unused', () => {
    const r = classifyEntries(['5.5.5.5'], [act('5.5.5.5', 120, 0, 0)], 30);
    expect(r[0].status).toBe('unused');
  });
  it('marks recent, stale and never-seen entries', () => {
    const r = classifyEntries(entries, activity, 30);
    expect(r.map((x) => x.status)).toEqual(['active', 'unused', 'active']);
    const none = classifyEntries(['9.9.9.9'], activity, 30);
    expect(none[0].status).toBe('never_seen');
  });
  it('matches CIDR members', () => {
    const r = classifyEntries(['3.3.3.0/29'], activity, 30);
    expect(r[0].matchedIps).toBe(1);
  });
  it('attaches SaaS rules that cover the entry', () => {
    const r = classifyEntries(['52.1.1.1'], [act('52.1.1.1', 1)], 30, [{ rule: 'DBT_CLOUD', cidr: '52.1.1.0/24' }]);
    expect(r[0].saasRules).toEqual(['DBT_CLOUD']);
  });
});

describe('seenNotAllowed', () => {
  it('lists recent IPs outside the allow-list', () => {
    const out = seenNotAllowed(['1.1.1.1'], [act('1.1.1.1', 1, 1, 5), act('8.8.8.8', 2, 1, 50)], 30);
    expect(out.map((a) => a.CLIENT_IP)).toEqual(['8.8.8.8']);
  });
});

describe('buildPolicyScript', () => {
  it('creates a candidate and leaves activation commented out', () => {
    const removed = classifyEntries(['10.0.0.1', '1.1.1.1'], [], 30);
    const s = buildPolicyScript({ policy: 'LIVE_POL', kept: ['2.2.2.2'], removed, days: 30, generatedAt: 'now', account: 'acct' });
    expect(s).toContain('CREATE OR REPLACE NETWORK POLICY "LIVE_POL_CANDIDATE"');
    expect(s).toContain("ALLOWED_IP_LIST = ('2.2.2.2')");
    expect(s).toContain('-- ALTER ACCOUNT SET NETWORK_POLICY');
    expect(s).not.toMatch(/^ALTER ACCOUNT/m);
    expect(s).toContain('WARNING: removed entries in private');
  });
  it('escapes quotes in entries', () => {
    const s = buildPolicyScript({ policy: 'P', kept: ["a'b"], removed: [], days: 30, generatedAt: 'now', account: 'a' });
    expect(s).toContain("('a''b')");
  });
});
