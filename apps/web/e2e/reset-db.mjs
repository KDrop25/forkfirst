// Resets the end-to-end database: fresh schema, migrations, reference data and a small fixture feed.
// Runs before the dev server starts, so the first request already finds the tables.
import {
  createDb,
  issues,
  labelAliasProposals,
  repos,
  runMigrations,
  seedReferenceData,
} from "@forkfirst/db";
import { loadCatalogue, syncCatalogue } from "@forkfirst/skills";
import { sql } from "drizzle-orm";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required for the e2e reset");
const { db, pool } = createDb(url);
await db.execute(sql`drop schema if exists public cascade`);
await db.execute(sql`drop schema if exists drizzle cascade`);
await db.execute(sql`create schema public`);
await runMigrations(db);
await seedReferenceData(db);
await syncCatalogue(db, loadCatalogue());

const [repo] = await db
  .insert(repos)
  .values({
    githubId: BigInt(1001),
    fullName: "acme/widgets",
    owner: "acme",
    name: "widgets",
    primaryLanguage: "TypeScript",
    languages: ["TypeScript", "Go"],
    frameworkHints: ["react"],
    topics: ["widgets"],
    license: "MIT",
    stars: 1200,
    eligible: true,
  })
  .returning({ id: repos.id });
if (!repo) throw new Error("fixture repo not created");

const base = { repoId: repo.id, nodeId: "I_node", updatedAt: new Date() };
await db.insert(issues).values([
  {
    ...base,
    githubId: BigInt(5101),
    number: 101,
    title: "Fix broken dark mode toggle",
    kinds: ["bug"],
    difficulty: 2,
    score: 80,
    comments: 1,
    bodyExcerpt: "Steps to reproduce: click the toggle twice.",
    bodyLength: 42,
    url: "https://github.com/acme/widgets/issues/101",
  },
  {
    ...base,
    githubId: BigInt(5102),
    number: 102,
    title: "Add docs for the widget API",
    kinds: ["docs"],
    difficulty: 1,
    score: 65,
    bodyExcerpt: "The API page is missing examples.",
    bodyLength: 33,
    url: "https://github.com/acme/widgets/issues/102",
  },
  {
    ...base,
    githubId: BigInt(5103),
    number: 103,
    title: "Closed already",
    kinds: ["bug"],
    difficulty: 3,
    score: 40,
    active: false,
    retiredReason: "closed",
    bodyExcerpt: "",
    bodyLength: 0,
    url: "https://github.com/acme/widgets/issues/103",
  },
  {
    ...base,
    githubId: BigInt(5104),
    number: 104,
    title: "Dark theme toggle ignores the saved cookie",
    kinds: ["bug"],
    difficulty: 2,
    score: 70,
    bodyExcerpt: "The toggle shows light after reload even when dark was saved.",
    bodyLength: 60,
    url: "https://github.com/acme/widgets/issues/104",
  },
]);
const windowEnd = new Date();
const windowStart = new Date(windowEnd.getTime() - 7 * 24 * 3600 * 1000);
// Fixture issue 5101 needs TypeScript and docs, so the For me page has something to rank.
await db.execute(
  sql`update issues set required_skills = '["typescript","docs"]'::jsonb where github_id = 5101`,
);

await db.insert(labelAliasProposals).values([
  { label: "needs-help", seenCount: 240, suggestedKind: "help-wanted", windowStart, windowEnd },
  { label: "area-docs", seenCount: 120, suggestedKind: "docs", windowStart, windowEnd },
  { label: "wontfix", seenCount: 90, suggestedKind: null, windowStart, windowEnd },
]);
await pool.end();
console.log("e2e database ready");
