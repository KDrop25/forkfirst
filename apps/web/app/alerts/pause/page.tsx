import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { verifiedChannel } from "@/lib/link-channel";
import { pauseAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PausePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const token = sp.t ?? "";
  if (sp.done === "paused") {
    return (
      <div className="mx-auto flex max-w-[400px] flex-col gap-4">
        <Notice tone="success">Alerts are paused for 7 days on this channel.</Notice>
        <form action={pauseAction}>
          <input type="hidden" name="t" value={token} />
          <input type="hidden" name="undo" value="1" />
          <Button variant="secondary">Undo, resume now</Button>
        </form>
      </div>
    );
  }
  if (sp.done === "undo") return <Notice tone="success">Alerts are back on for this channel.</Notice>;
  if (sp.done === "0") return <Notice tone="error">This link is invalid or has expired.</Notice>;
  const channel = token ? await verifiedChannel(token, "pause") : null;
  if (!channel) return <Notice tone="error">This link is invalid or has expired.</Notice>;
  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-4">
      <h1 className="text-2xl">Pause alerts for 7 days?</h1>
      <p className="text-muted">
        Nothing is lost. Alerts restart on their own after 7 days, or sooner if you resume.
      </p>
      <form action={pauseAction}>
        <input type="hidden" name="t" value={token} />
        <Button>Pause for 7 days</Button>
      </form>
    </div>
  );
}
