/**
 * Bengali digit conversion leaf module (#481). Kept dependency-free
 * (no LanguageContext/Auth chain) so lib code in the entry chunk and
 * lib unit tests can import it without pulling React/Firebase in.
 * Re-exported from ./format next to the other locale helpers.
 */
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function toBengaliDigits(value: string | number): string {
  return String(value).replace(/\d/g, (digit) => BN_DIGITS[Number(digit)]);
}

/**
 * Bengali digits (০-৯) typed/pasted with a Bangla keyboard become the
 * same ASCII digits, never silently stripped. Other characters are
 * left untouched so callers keep their own sanitizing rules.
 */
export function fromBengaliDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => String(BN_DIGITS.indexOf(digit)));
}
