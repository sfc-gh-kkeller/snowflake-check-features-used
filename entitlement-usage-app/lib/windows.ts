/** Usage windows the precomputed tables carry a counter column for. */
export const WINDOWS = [7, 30, 90, 180] as const;
export type WindowDays = (typeof WINDOWS)[number];
export const DEFAULT_WINDOW: WindowDays = 30;

/** Parse a `window` query value; anything unexpected falls back to the default. */
export function parseWindow(value: string | null | undefined): WindowDays {
  const n = Number(value);
  return (WINDOWS as readonly number[]).includes(n) ? (n as WindowDays) : DEFAULT_WINDOW;
}

/** Column in USER_ENTITLEMENT_USAGE holding the use count for a window. Whitelisted, safe to interpolate. */
export function usesColumn(window: WindowDays): string {
  return `USES_${window}D`;
}
