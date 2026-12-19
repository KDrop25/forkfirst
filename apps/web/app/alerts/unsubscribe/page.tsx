import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { verifiedChannel } from "@/lib/link-channel";
import { unsubscribeAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const token = sp.t ?? "";
  if (sp.done !== undefined) {
    return sp.done === "1" ? (
      <Notice tone="success">You are unsubscribed from this channel. You can add it again in Alerts.</Notice>
    ) : (
      <Notice tone="error">This link is invalid or has expired.</Notice>
    );
  }
  const channel = token ? await verifiedChannel(token, "unsub") : null;
  if (!channel) return <Notice tone="error">This link is invalid or has expired.</Notice>;
  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-4">
      <h1 className="text-2xl">Unsubscribe this channel?</h1>
      <p className="text-muted">
        You will stop getting alerts on{" "}
        {channel.kind === "email" ? "this email address" : `this ${channel.kind} channel`}.
      </p>
      <form action={unsubscribeAction}>
        <input type="hidden" name="t" value={token} />
        <Button>Unsubscribe</Button>
      </form>
    </div>
  );
}
