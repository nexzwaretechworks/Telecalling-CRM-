/**
 * Phone handling. Numbers are stored in E.164 so that "098400 12345", "+91 98400-12345" and "9840012345" compare equal.
 * Demo data uses +91 1XXXXXXXXX. Indian mobile numbers start with 6 to 9, so those can never reach a real subscriber.
 */
export function normalizePhone(input: string | null | undefined, defaultCountry = '91'): string | null {
  if (!input) return null;
  const raw = String(input).trim();
  const international = raw.startsWith('+') || raw.startsWith('00');
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
  if (!international) {
    digits = digits.replace(/^0+/, '');
    if (digits.length === 10) digits = defaultCountry + digits;
    else if (!(digits.length === 12 && digits.startsWith(defaultCountry))) return null;
  }
  if (digits.startsWith('91')) {
    const national = digits.slice(2);
    return /^[16-9]\d{9}$/.test(national) ? `+${digits}` : null;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}

export const isDemoPhone = (e164: string) => /^\+911\d{9}$/.test(e164);

export function formatPhone(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** "+91 98XXX 43210": enough to recognise a customer without exposing the number. */
export function maskPhone(e164: string): string {
  const m = /^\+91(\d{2})\d{3}(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]}XXX ${m[2]}` : `${e164.slice(0, 4)}${'X'.repeat(Math.max(0, e164.length - 8))}${e164.slice(-4)}`;
}
