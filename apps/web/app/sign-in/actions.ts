"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import {
  encodePending,
  PENDING_MAX_AGE_SECONDS,
  PENDING_SIGNIN_COOKIE,
  RESEND_AT_COOKIE,
} from "@/lib/pending-email";

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function safeCallback(value: FormDataEntryValue | null): string {
  const v = typeof value === "string" ? value : "/";
  // Only same-site relative paths. Anything else goes to the feed.
  return v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

export async function signInWithEmail(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const callbackUrl = safeCallback(formData.get("callbackUrl"));
  if (!EMAIL.test(email)) {
    redirect(`/sign-in?error=email&callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }
  // redirect:false keeps Auth.js from sending the browser to its built-in verify page. We show our own.
  let sent = true;
  try {
    await signIn("nodemailer", { email, redirect: false, redirectTo: callbackUrl });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("NEXT_REDIRECT")) throw err;
    sent = false;
  }
  if (sent) {
    // Remember the address (httpOnly) for the Resend button, and start the resend cooldown.
    const jar = await cookies();
    const cookieOpts = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/sign-in",
      maxAge: PENDING_MAX_AGE_SECONDS,
    };
    jar.set(PENDING_SIGNIN_COOKIE, encodePending({ email, callbackUrl }), cookieOpts);
    jar.set(RESEND_AT_COOKIE, String(Date.now()), cookieOpts);
  }
  redirect(
    sent
      ? "/sign-in/check-email"
      : `/sign-in?error=email_send&callbackUrl=${encodeURIComponent(callbackUrl)}`,
  );
}

export async function signInWithGitHub(formData: FormData): Promise<void> {
  // Every GitHub sign-in passes the optional language step. It only shows once per account, then forwards.
  const next = safeCallback(formData.get("callbackUrl"));
  await signIn("github", { redirectTo: `/sign-in/languages?next=${encodeURIComponent(next)}` });
}
