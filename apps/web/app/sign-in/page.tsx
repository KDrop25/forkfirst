import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { Notice } from "@/components/Notice";
import { githubEnabled } from "@/lib/env";
import { signInWithEmail, signInWithGitHub } from "./actions";

export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const callbackUrl = sp.callbackUrl ?? "/";
  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-6">
      <h1 className="text-2xl">Sign in to ForkFirst</h1>
      {sp.error === "email" ? <Notice tone="error">Enter a valid email address.</Notice> : null}
      {sp.error === "AccessDenied" || sp.error === "Verification" ? (
        <Notice tone="error">That sign-in link is expired or was already used. Request a new one.</Notice>
      ) : null}
      {sp.error === "OAuthSignin" || sp.error === "OAuthCallback" ? (
        <Notice tone="error">Sign-in was cancelled. Nothing was changed.</Notice>
      ) : null}

      {githubEnabled() ? (
        <form action={signInWithGitHub} className="flex flex-col gap-2">
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <Button>Continue with GitHub</Button>
          <p className="text-sm text-muted">We only ask to read your public profile.</p>
        </form>
      ) : null}

      {githubEnabled() ? (
        <div className="flex items-center gap-3 text-sm text-muted">
          <span aria-hidden="true" className="h-px flex-1 bg-line" />
          <span>or</span>
          <span aria-hidden="true" className="h-px flex-1 bg-line" />
        </div>
      ) : null}

      <form action={signInWithEmail} className="flex flex-col gap-4">
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <Field id="email" label="Email">
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            className={inputClass}
          />
        </Field>
        <Button variant={githubEnabled() ? "secondary" : "primary"}>Email me a sign-in link</Button>
      </form>
    </div>
  );
}
