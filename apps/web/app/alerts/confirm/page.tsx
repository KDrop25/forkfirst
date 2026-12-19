import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { verifiedChannel } from "@/lib/link-channel";
import { confirmAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const token = sp.t ?? "";
  if (sp.done === "1") return <Notice tone="success">Confirmed. Alerts can now go to this address.</Notice>;
  if (sp.done === "0")
    return (
      <Notice tone="error">This link is invalid or has expired. Add the address again in Alerts.</Notice>
    );
  const channel = token ? await verifiedChannel(token, "confirm") : null;
  if (!channel)
    return (
      <Notice tone="error">This link is invalid or has expired. Add the address again in Alerts.</Notice>
    );
  if (channel.confirmedAt) return <Notice tone="success">This address is already confirmed.</Notice>;
  return (
    <div className="mx-auto flex max-w-[400px] flex-col gap-4">
      <h1 className="text-2xl">Confirm this email address</h1>
      <p className="text-muted">We never send alerts to an address until its owner confirms it here.</p>
      <form action={confirmAction}>
        <input type="hidden" name="t" value={token} />
        <Button>Confirm address</Button>
      </form>
    </div>
  );
}
