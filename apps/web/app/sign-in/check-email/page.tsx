import { cookies } from "next/headers";
import Link from "next/link";
import {
  decodePending,
  maskEmail,
  PENDING_SIGNIN_COOKIE,
  RESEND_AT_COOKIE,
  RESEND_COOLDOWN_SECONDS,
} from "@/lib/pending-email";
import { ResendButton } from "./ResendButton";

export const dynamic = "force-dynamic";

export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ resent?: string }>;
}) {
  const { resent } = await searchParams;
  const jar = await cookies();
  const pending = decodePending(jar.get(PENDING_SIGNIN_COOKIE)?.value);
  const lastSent = Number(jar.get(RESEND_AT_COOKIE)?.value ?? 0);
  const elapsed = Math.floor((Date.now() - lastSent) / 1000);
  const initialCooldown = lastSent ? Math.max(0, RESEND_COOLDOWN_SECONDS - elapsed) : 0;

  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-4">
      <h1 className="text-2xl">Check your inbox</h1>
      <p>
        {pending
          ? `Check ${maskEmail(pending.email)} for a link. It expires in 15 minutes and works once.`
          : "We sent a sign-in link. It expires in 15 minutes and works once."}
      </p>
      {resent === "1" ? <p className="text-sm text-success">A new link is on its way.</p> : null}
      {resent === "wait" ? (
        <p className="text-sm text-warning">Please wait a minute before asking for another link.</p>
      ) : null}
      {resent === "failed" ? (
        <p role="alert" className="text-sm text-danger">
          We could not send the link. Try again in a moment.
        </p>
      ) : null}
      {pending ? <ResendButton initialCooldown={initialCooldown} /> : null}
      <p className="text-sm text-muted">Nothing arrived? Check spam, then try again.</p>
      <Link href="/sign-in" className="text-accent underline-offset-4 hover:underline">
        Use a different email
      </Link>
    </div>
  );
}
