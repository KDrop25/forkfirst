import { licenceUrl, sourceRepoUrl } from "@/lib/env";

export function AppFooter() {
  return (
    <footer className="border-t border-line text-sm text-muted">
      <div className="mx-auto flex max-w-6xl flex-wrap gap-x-5 gap-y-2 px-4 py-6 md:px-6 lg:px-8">
        <span>ForkFirst is free and open source</span>
        <a href={sourceRepoUrl()} className="text-ink underline-offset-4 hover:underline">
          Source on GitHub
        </a>
        <a href={licenceUrl()} className="text-ink underline-offset-4 hover:underline">
          MIT licence
        </a>
        <a href="/maintainers/opt-out" className="text-ink underline-offset-4 hover:underline">
          Opt out your repo
        </a>
        <span>Made by Vyska Technologies</span>
      </div>
    </footer>
  );
}
