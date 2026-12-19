/**
 * The address a sign-in link was sent to, kept in an httpOnly cookie so it never appears in a URL or a log.
 * The check-email page reads it to offer "Resend" without asking for the address again.
 */
export const PENDING_SIGNIN_COOKIE = "ff_pending_signin";
/** Unix milliseconds of the last link sent, so the server can enforce the resend cooldown too. */
export const RESEND_AT_COOKIE = "ff_resend_at";
export const RESEND_COOLDOWN_SECONDS = 60;
export const PENDING_MAX_AGE_SECONDS = 15 * 60;

export interface PendingSignIn {
  email: string;
  callbackUrl: string;
}

export function encodePending(value: PendingSignIn): string {
  return encodeURIComponent(JSON.stringify(value));
}

export function decodePending(raw: string | undefined): PendingSignIn | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as Partial<PendingSignIn>;
    return typeof v.email === "string" && typeof v.callbackUrl === "string"
      ? { email: v.email, callbackUrl: v.callbackUrl }
      : null;
  } catch {
    return null;
  }
}

/** "karan25.pvt@gmail.com" becomes "k•••@gmail.com". */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "your address";
  return `${email.charAt(0)}•••${email.slice(at)}`;
}
