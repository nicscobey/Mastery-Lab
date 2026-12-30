/**
 * Whether a number has at most two decimals, as points and scores do. Never
 * compare `Math.round(n * 100)` with `n * 100`: 1.1 * 100 is 110.00000000000001.
 */
export const atMostTwoDecimals = (n: number) => Number.isFinite(n) && Math.round(n * 100) / 100 === n;
