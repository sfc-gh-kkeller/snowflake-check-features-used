/** Pure decision for the Rebuild button: has the task run we started finished, and how? */

export type TaskRun = {
  STATE: string;
  ERROR_MESSAGE: string | null;
  SCHEDULED_TIME: string | null;
  COMPLETED_TIME: string | null;
};

export type RebuildStatus = { refreshedAt: string | null; run: TaskRun | null };

export type RebuildOutcome =
  | { kind: 'running' }
  | { kind: 'done'; at: string }
  | { kind: 'skipped' }
  | { kind: 'failed'; message: string }
  | { kind: 'timeout' };

/** Snowflake timestamps carry up to 9 fractional digits; JavaScript parses at most 3. */
export function toMs(v: string | null | undefined): number | null {
  if (!v) return null;
  const ms = new Date(v.replace(/(\.\d{3})\d+/, '$1')).getTime();
  return Number.isNaN(ms) ? null : ms;
}

const TIMEOUT_MS = 15 * 60_000;
// EXECUTE TASK schedules the run a moment after the request; allow for clock rounding.
const SLACK_MS = 60_000;

export function rebuildOutcome(opts: {
  startedAt: string;
  previousRefreshedAt: string | null;
  status: RebuildStatus;
  now?: number;
}): RebuildOutcome {
  const started = toMs(opts.startedAt) ?? 0;
  const now = opts.now ?? Date.now();
  const refreshed = toMs(opts.status.refreshedAt);
  const previous = toMs(opts.previousRefreshedAt);
  if (refreshed !== null && refreshed > (previous ?? started - SLACK_MS) && refreshed >= started - SLACK_MS) {
    return { kind: 'done', at: opts.status.refreshedAt as string };
  }
  const run = opts.status.run;
  const ours = run && (toMs(run.SCHEDULED_TIME) ?? 0) >= started - SLACK_MS;
  if (ours && (run.STATE === 'FAILED' || run.STATE === 'CANCELLED')) {
    return { kind: 'failed', message: run.ERROR_MESSAGE ?? run.STATE.toLowerCase() };
  }
  // The task finished but REFRESH_LOG did not move: the lock skipped it because another rebuild was running.
  if (ours && run.STATE === 'SUCCEEDED') return { kind: 'skipped' };
  if (now - started > TIMEOUT_MS) return { kind: 'timeout' };
  return { kind: 'running' };
}
