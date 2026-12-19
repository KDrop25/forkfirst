import Link from "next/link";
import { currentUserId } from "@/lib/session";
import { ThemeToggle } from "./ThemeToggle";

const NAV = [
  { href: "/", label: "Issues" },
  { href: "/maintainers/opt-out", label: "Maintainers" },
  { href: "/docs/mcp", label: "Docs" },
];

export async function AppHeader() {
  const userId = await currentUserId();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 md:px-6 lg:px-8">
        <Link href="/" className="font-bold text-ink no-underline">
          ForkFirst
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-5 text-sm sm:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="text-ink underline-offset-4 hover:underline">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 whitespace-nowrap text-sm">
          <ThemeToggle />
          {userId ? (
            <>
              <Link href="/for-me" className="text-ink underline-offset-4 hover:underline">
                For me
              </Link>
              <Link href="/settings/filters" className="text-ink underline-offset-4 hover:underline">
                Saved filters
              </Link>
              <Link href="/settings/alerts" className="text-ink underline-offset-4 hover:underline">
                Alerts
              </Link>
            </>
          ) : (
            <Link
              href="/sign-in"
              className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 font-medium text-ink hover:bg-surface"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
