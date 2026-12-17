/** `n` kept between `min` and `max` — a share between none and all by default. */
export function clamp(n: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, n));
}
