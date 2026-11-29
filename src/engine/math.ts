/**
 * exp / ln built from + - * / only. Math.exp, Math.log and Math.pow may differ in
 * the last bits between JavaScript engines, which would break replays across
 * browsers; basic IEEE operations never do.
 */
const LN2 = 0.6931471805599453;

export function exp(x: number): number {
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= 18; i++) {
    term = (term * r) / i;
    sum += term;
  }
  for (let i = 0; i < k; i++) sum *= 2;
  for (let i = 0; i > k; i--) sum /= 2;
  return sum;
}

export function ln(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) throw new RangeError(`ln(${x})`);
  let m = x;
  let k = 0;
  while (m >= 1.5) {
    m /= 2;
    k++;
  }
  while (m < 0.75) {
    m *= 2;
    k--;
  }
  const z = (m - 1) / (m + 1);
  const square = z * z;
  let power = z;
  let sum = 0;
  for (let i = 1; i <= 29; i += 2) {
    sum += power / i;
    power *= square;
  }
  return 2 * sum + k * LN2;
}

export const pow = (base: number, exponent: number): number => exp(exponent * ln(base));
