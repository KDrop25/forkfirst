// Test-only helper for e2e/alerts-delivery.spec.ts. Playwright loads TypeScript as CommonJS and cannot import the
// ESM workspace packages, so the spec calls this script with one JSON operation on stdin and reads JSON on stdout.
// It needs DATABASE_URL (the disposable e2e database) and ALERT_LINK_SECRET.
import { readFileSync } from "node:fs";
import { buildLinks } from "@forkfirst/alerts";
import { alertChannels, createDb, savedFilters, telegramLinkCodes, users } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";

const { db, pool } = createDb(process.env.DATABASE_URL);
const { op, args } = JSON.parse(readFileSync(0, "utf8"));

const iso = (d) => (d ? new Date(d).toISOString() : null);
const shapeChannel = (c) => ({
  id: c.id,
  userId: c.userId,
  kind: c.kind,
  address: c.address,
  confirmedAt: iso(c.confirmedAt),
  pausedUntil: iso(c.pausedUntil),
});

const ops = {
  async insertFilter({ userId, name }) {
    const [row] = await db
      .insert(savedFilters)
      .values({
        userId,
        name,
        criteria: { languages: [], frameworks: [], kinds: [], difficulties: [], minStars: 0, minScore: 0 },
        channels: ["email"],
        timezone: "UTC",
      })
      .returning({ id: savedFilters.id });
    return { id: row?.id ?? null };
  },
  async filterNames({ userId }) {
    const rows = await db
      .select({ name: savedFilters.name })
      .from(savedFilters)
      .where(eq(savedFilters.userId, userId));
    return rows.map((r) => r.name);
  },
  async insertUser({ id, email }) {
    await db.insert(users).values({ id, email, emailVerified: new Date() });
    return {};
  },
  async deleteUser({ id }) {
    await db.delete(users).where(eq(users.id, id));
    return {};
  },
  async insertChannel({ userId, kind, address }) {
    const [row] = await db
      .insert(alertChannels)
      .values({ userId, kind, address, confirmedAt: new Date() })
      .returning({ id: alertChannels.id });
    return { id: row?.id ?? null };
  },
  async insertCode({ code, userId, expiresInMs }) {
    await db
      .insert(telegramLinkCodes)
      .values({ code, userId, expiresAt: new Date(Date.now() + expiresInMs) });
    return {};
  },
  async telegramChannels({ userId }) {
    const rows = await db
      .select()
      .from(alertChannels)
      .where(and(eq(alertChannels.userId, userId), eq(alertChannels.kind, "telegram")));
    return rows.map(shapeChannel);
  },
  async channel({ id }) {
    const [row] = await db.select().from(alertChannels).where(eq(alertChannels.id, id));
    return row ? shapeChannel(row) : null;
  },
  async links({ userId, channelId, nowSeconds }) {
    return buildLinks({
      siteUrl: process.env.SITE_URL,
      secret: process.env.ALERT_LINK_SECRET,
      userId,
      channelId,
      nowSeconds,
    });
  },
};

try {
  const out = await ops[op](args);
  process.stdout.write(JSON.stringify(out === undefined ? {} : out));
} finally {
  await pool.end();
}
