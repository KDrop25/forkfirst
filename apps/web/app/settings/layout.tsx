import Link from "next/link";
import { requireUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireUserId("/settings/filters");
  return (
    <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[220px_1fr] lg:gap-10">
      <nav aria-label="Account" className="flex gap-5 overflow-x-auto text-sm lg:flex-col lg:gap-2">
        <Link
          href="/settings/filters"
          className="whitespace-nowrap py-2 text-ink underline-offset-4 hover:underline"
        >
          Saved filters
        </Link>
        <Link
          href="/settings/alerts"
          className="whitespace-nowrap py-2 text-ink underline-offset-4 hover:underline"
        >
          Alerts
        </Link>
        <Link
          href="/settings/profile"
          className="whitespace-nowrap py-2 text-ink underline-offset-4 hover:underline"
        >
          Skill profile
        </Link>
        <Link
          href="/settings/connected-apps"
          className="whitespace-nowrap py-2 text-ink underline-offset-4 hover:underline"
        >
          Connected apps
        </Link>
        <Link
          href="/settings/account"
          className="whitespace-nowrap py-2 text-ink underline-offset-4 hover:underline"
        >
          Account
        </Link>
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
