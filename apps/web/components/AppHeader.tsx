import Link from "next/link";
import { currentUserId } from "@/lib/session";
import { ThemeToggle } from "./ThemeToggle";

const NAV = [
  { href: "/", label: "Issues" },
  { href: "/maintainers/opt-out", label: "Maintainers" },
  { href: "/docs/mcp", label: "Docs" },
];

const ACCOUNT_NAV = [
  { href: "/for-me", label: "For me" },
  { href: "/settings/filters", label: "Saved filters" },
  { href: "/settings/alerts", label: "Alerts" },
];

const LINK = "text-ink underline-offset-4 hover:underline";

export async function AppHeader() {
  const userId = await currentUserId();
  const account = userId ? ACCOUNT_NAV : [];
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 md:px-6 lg:px-8">
        <Link href="/" className="font-bold text-ink no-underline">
          ForkFirst
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-5 text-sm sm:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={LINK}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 whitespace-nowrap text-sm">
          <ThemeToggle />
          {userId ? (
            <nav aria-label="Signed in" className="hidden items-center gap-5 md:flex">
              {account.map((n) => (
                <Link key={n.href} href={n.href} className={LINK}>
                  {n.label}
                </Link>
              ))}
            </nav>
          ) : (
            <Link
              href="/sign-in"
              className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 font-medium text-ink hover:bg-surface"
            >
              Sign in
            </Link>
          )}
          {/* Below md the links that do not fit move into this native disclosure menu. It needs no script. */}
          <details className="relative md:hidden">
            <summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-md border border-line-strong px-3 font-medium text-ink hover:bg-surface [&::-webkit-details-marker]:hidden">
              Menu
            </summary>
            <nav
              aria-label="Menu"
              className="absolute right-0 top-11 z-50 flex w-56 flex-col gap-1 rounded-md border border-line bg-raised p-2 shadow-lg"
            >
              {[...NAV, ...account].map((n) => (
                <Link key={n.href} href={n.href} className={`rounded-sm px-3 py-2 ${LINK} no-underline`}>
                  {n.label}
                </Link>
              ))}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
