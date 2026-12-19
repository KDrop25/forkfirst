import { alertChannels } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import { Button } from "@/components/Button";
import { Field, inputClass } from "@/components/Field";
import { Notice } from "@/components/Notice";
import { ensureAccountEmailChannel } from "@/lib/channels";
import { appDb } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { requireUserId } from "@/lib/session";
import {
  addEmailAction,
  createTelegramCodeAction,
  pauseAllAction,
  removeChannelAction,
  unsubscribeEverythingAction,
} from "./actions";
import { PushButton } from "./PushButton";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | undefined>;

const STATUS: Record<string, [tone: "success" | "error" | "info", text: string]> = {
  confirm_sent: [
    "success",
    "We sent a confirmation link. Nothing goes to that address until you confirm it.",
  ],
  already_confirmed: ["info", "That address is already confirmed."],
  is_account: [
    "info",
    "That is your account email. It is already used for alerts once you have signed in with the link.",
  ],
  bad_email: ["error", "Enter a valid email address."],
  send_failed: ["error", "We could not send the confirmation email. Try again later."],
  not_configured: ["error", "Email is not set up on this server yet."],
  removed: ["success", "Removed."],
  paused_all: ["success", "All alerts are paused for 7 days."],
  unsubscribed_all: ["success", "You are unsubscribed from everything. Your saved filters are switched off."],
};

export default async function AlertsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const userId = await requireUserId("/settings/alerts");
  const db = appDb();
  await ensureAccountEmailChannel(db, userId);
  const sp = await searchParams;
  const channels = await db.select().from(alertChannels).where(eq(alertChannels.userId, userId));
  const emails = channels.filter((c) => c.kind === "email");
  const telegrams = channels.filter((c) => c.kind === "telegram");
  const pushes = channels.filter((c) => c.kind === "push");
  const pushKey = process.env.VAPID_PUBLIC_KEY ?? null;
  const botName = process.env.TELEGRAM_BOT_USERNAME ?? null;
  const status = sp.status ? STATUS[sp.status] : undefined;

  return (
    <div className="flex flex-col gap-10">
      <h1 className="text-2xl">Alerts</h1>
      {status ? <Notice tone={status[0]}>{status[1]}</Notice> : null}

      <section aria-labelledby="email-heading" className="flex flex-col gap-4">
        <h2 id="email-heading" className="text-lg">
          Email
        </h2>
        {emails.length === 0 ? (
          <p className="text-sm text-muted">No email address yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {emails.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-mono text-sm">{c.address}</p>
                  <p className="text-sm">
                    {c.confirmedAt ? (
                      <span className="text-success">Confirmed</span>
                    ) : (
                      <span className="text-warning">Waiting for confirmation</span>
                    )}
                  </p>
                </div>
                <form action={removeChannelAction.bind(null, c.id)}>
                  <Button variant="secondary">Remove {c.address}</Button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted">We never send alerts to an unconfirmed address.</p>
        <form action={addEmailAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field id="alert-email" label="Add another email address">
              <input
                id="alert-email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                required
                className={inputClass}
              />
            </Field>
          </div>
          <Button variant="secondary">Send confirmation</Button>
        </form>
      </section>

      <section aria-labelledby="telegram-heading" className="flex flex-col gap-4">
        <h2 id="telegram-heading" className="text-lg">
          Telegram
        </h2>
        {telegrams.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {telegrams.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <p className="text-sm">Connected{c.meta.name ? ` as ${c.meta.name}` : ""}</p>
                <form action={removeChannelAction.bind(null, c.id)}>
                  <Button variant="secondary">Disconnect Telegram</Button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
        {botName ? (
          sp.code ? (
            <div className="flex flex-col gap-3 rounded-md bg-surface p-4">
              <p className="text-sm">
                Open the bot and send this code. It works once and expires in 10 minutes.
              </p>
              <code className="num font-mono text-2xl tracking-widest">{sp.code}</code>
              <a
                href={`https://t.me/${botName}?start=${encodeURIComponent(sp.code)}`}
                rel="noopener noreferrer"
                target="_blank"
                className="text-accent underline-offset-4 hover:underline"
              >
                Open the ForkFirst bot <span className="sr-only">(opens Telegram)</span>
              </a>
            </div>
          ) : (
            <form action={createTelegramCodeAction}>
              <Button variant="secondary">Connect Telegram</Button>
            </form>
          )
        ) : (
          <p className="text-sm text-muted">Telegram is not set up on this server.</p>
        )}
      </section>

      <section aria-labelledby="push-heading" className="flex flex-col gap-4">
        <h2 id="push-heading" className="text-lg">
          Browser notifications
        </h2>
        <PushButton publicKey={pushKey} active={pushes.length > 0} />
      </section>

      <section aria-labelledby="global-heading" className="flex flex-col gap-4 border-t border-line pt-6">
        <h2 id="global-heading" className="text-lg">
          All alerts
        </h2>
        <div className="flex flex-wrap gap-3">
          <form action={pauseAllAction}>
            <Button variant="secondary">Pause all alerts for 7 days</Button>
          </form>
          <form action={unsubscribeEverythingAction}>
            <Button variant="danger">Unsubscribe from everything</Button>
          </form>
        </div>
        <p className="text-xs text-muted">
          Every alert also has its own unsubscribe and pause links. Site: {siteUrl()}
        </p>
      </section>
    </div>
  );
}
