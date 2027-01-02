// These frequencies describe a single metric ranking, never end-to-end answer correctness.
export const binOf = (gap) => Math.min(4, Math.floor(Math.max(0, gap) * 5));
export function estimate(n, correct) {
  if (n < 0 || correct < 0 || correct > n) throw Error('INVALID_COUNTS');
  return { n, correct, smoothed: (correct + 1) / (n + 2), lowSupport: n < 30 };
}
export function calibrated(result, bins) {
  const bucket = binOf(result.gap),
    stats = bins[bucket];
  const caution =
    result.degraded.length || stats.lowSupport || result.band !== 'high' || stats.smoothed < 0.95;
  return {
    bucket,
    margin: result.gap,
    ...stats,
    recommendation: caution ? 'CHECK' : 'ELIGIBLE_FOR_SEPARATE_VALIDATION',
  };
}
