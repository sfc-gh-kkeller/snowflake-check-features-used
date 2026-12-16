import { describe, expect, it } from 'vitest';
import { rebuildOutcome, toMs } from '../../lib/rebuild';

const start = '2026-12-16T10:00:00.000000000-08:00';
const at = (min: number) => new Date(toMs(start)! + min * 60_000).toISOString();
const run = (state: string, scheduledMin = 0, error: string | null = null) => ({
  STATE: state,
  ERROR_MESSAGE: error,
  SCHEDULED_TIME: at(scheduledMin),
  COMPLETED_TIME: null,
});

describe('toMs', () => {
  it('parses Snowflake nanosecond timestamps', () => {
    expect(toMs('2026-12-16T10:00:00.123456789-08:00')).toBe(toMs('2026-12-16T10:00:00.123-08:00'));
    expect(toMs(null)).toBeNull();
  });
});

describe('rebuildOutcome', () => {
  const base = { startedAt: start, previousRefreshedAt: at(-60) };
  it('is running while nothing changed', () => {
    expect(rebuildOutcome({ ...base, status: { refreshedAt: at(-60), run: run('EXECUTING') }, now: toMs(at(2))! }).kind).toBe('running');
  });
  it('is done once REFRESH_LOG moves past the previous rebuild', () => {
    expect(rebuildOutcome({ ...base, status: { refreshedAt: at(4), run: run('SUCCEEDED') }, now: toMs(at(4))! }).kind).toBe('done');
  });
  it('reports failure of our run', () => {
    const o = rebuildOutcome({ ...base, status: { refreshedAt: at(-60), run: run('FAILED', 0, 'boom') }, now: toMs(at(3))! });
    expect(o).toEqual({ kind: 'failed', message: 'boom' });
  });
  it('ignores an older failed run', () => {
    expect(rebuildOutcome({ ...base, status: { refreshedAt: at(-60), run: run('FAILED', -90) }, now: toMs(at(1))! }).kind).toBe('running');
  });
  it('reports a lock skip when our run succeeded but nothing was rebuilt', () => {
    expect(rebuildOutcome({ ...base, status: { refreshedAt: at(-60), run: run('SUCCEEDED') }, now: toMs(at(1))! }).kind).toBe('skipped');
  });
  it('times out after 15 minutes', () => {
    expect(rebuildOutcome({ ...base, status: { refreshedAt: at(-60), run: null }, now: toMs(at(16))! }).kind).toBe('timeout');
  });
});
