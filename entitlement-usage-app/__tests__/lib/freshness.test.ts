import { describe, expect, it } from 'vitest';
import { completeThrough, summarizeFreshness, type FreshnessRow } from '../../lib/freshness';

const row = (over: Partial<FreshnessRow>): FreshnessRow => ({
  SOURCE: 'QUERY_HISTORY',
  ACCOUNT_USAGE_NEWEST: '2026-12-16T09:00:00Z',
  LIVE_NEWEST: '2026-12-16T09:40:00Z',
  LIVE_ROWS: 120,
  TRUNCATED: false,
  COVERAGE: 'Complete: 3 of 3 users visible in the overlap hour',
  ERROR: null,
  ...over,
});

describe('summarizeFreshness', () => {
  it('uses the live gap fill when it is complete', () => {
    const [item] = summarizeFreshness([row({})]);
    expect(item.live).toBe(true);
    expect(item.through).toBe('2026-12-16T09:40:00Z');
    expect(item.warnings).toEqual([]);
  });
  it('falls back to ACCOUNT_USAGE and warns when truncated', () => {
    const [item] = summarizeFreshness([row({ TRUNCATED: 'true' })]);
    expect(item.live).toBe(false);
    expect(item.through).toBe('2026-12-16T09:00:00Z');
    expect(item.warnings[0]).toMatch(/10,000-row limit/);
  });
  it('falls back and warns when the gap fill errored', () => {
    const [item] = summarizeFreshness([row({ ERROR: 'internal error' })]);
    expect(item.live).toBe(false);
    expect(item.warnings[0]).toMatch(/failed/);
  });
  it('warns on partial coverage but still uses live rows', () => {
    const [item] = summarizeFreshness([row({ COVERAGE: 'Partial: 2 of 5 users visible in the overlap hour' })]);
    expect(item.live).toBe(true);
    expect(item.warnings[0]).toMatch(/2 of 5 users/);
  });
});

describe('completeThrough', () => {
  it('returns the oldest feed time', () => {
    const items = summarizeFreshness([
      row({}),
      row({ SOURCE: 'ACCESS_HISTORY', ACCOUNT_USAGE_NEWEST: '2026-12-16T07:00:00Z', LIVE_NEWEST: null, LIVE_ROWS: 0 }),
    ]);
    expect(completeThrough(items)).toBe('2026-12-16T07:00:00Z');
  });
});
