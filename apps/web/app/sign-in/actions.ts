"use server";

import { redirect } from "next/navigation";
import { signIn } from "@/auth";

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
  redirect(
    sent
      ? "/sign-in/check-email"
      : `/sign-in?error=email_send&callbackUrl=${encodeURIComponent(callbackUrl)}`,
  );
}

export async function signInWithGitHub(formData: FormData): Promise<void> {
  await signIn("github", { redirectTo: safeCallback(formData.get("callbackUrl")) });
}
