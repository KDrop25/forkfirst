"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import {
  decodePending,
  encodePending,
  PENDING_MAX_AGE_SECONDS,
  PENDING_SIGNIN_COOKIE,
  RESEND_AT_COOKIE,
  RESEND_COOLDOWN_SECONDS,
} from "@/lib/pending-email";

/** Sends the sign-in link again to the address kept in the cookie. The server enforces the 60 second cooldown. */
export async function resendSignInAction(): Promise<void> {
  const jar = await cookies();
  const pending = decodePending(jar.get(PENDING_SIGNIN_COOKIE)?.value);
  if (!pending) redirect("/sign-in");

  const lastSent = Number(jar.get(RESEND_AT_COOKIE)?.value ?? 0);
  if (lastSent && Date.now() - lastSent < RESEND_COOLDOWN_SECONDS * 1000) {
    redirect("/sign-in/check-email?resent=wait");
  }

  let sent = true;
  try {
    await signIn("nodemailer", { email: pending.email, redirect: false, redirectTo: pending.callbackUrl });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("NEXT_REDIRECT")) throw err;
    sent = false;
  }
  if (!sent) redirect("/sign-in/check-email?resent=failed");

  const cookieOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/sign-in",
    maxAge: PENDING_MAX_AGE_SECONDS,
  };
  jar.set(RESEND_AT_COOKIE, String(Date.now()), cookieOpts);
  jar.set(PENDING_SIGNIN_COOKIE, encodePending(pending), cookieOpts);
  redirect("/sign-in/check-email?resent=1");
}
