export const MOBILE_DIGITS_LENGTH = 10;
export const MOBILE_REGEX_10 = /^\d{10}$/;

/**
 * Strips any non-numeric characters and limits the value to 10 digits.
 */
export function sanitizeMobileInput(value: unknown): string {
  return String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, MOBILE_DIGITS_LENGTH);
}

/**
 * Validates that a mobile phone string has strictly 10 numeric digits.
 */
export function isValidMobile10(value: unknown): boolean {
  return MOBILE_REGEX_10.test(String(value ?? '').trim());
}
