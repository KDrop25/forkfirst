"use server";

import { ISSUE_KINDS, labelAliases, labelAliasProposals } from "@forkfirst/db";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { appDb } from "@/lib/db";

const KINDS = new Set(ISSUE_KINDS.map((k) => k.kind));

/**
 * Accepts a proposal: the label becomes an alias for the chosen kind, and the next poll picks it up.
 * Only an admin can call this; the check runs again here, not only on the page.
 */
export async function acceptProposalAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(formData.get("id"));
  const kind = String(formData.get("kind") ?? "");
  if (!Number.isInteger(id) || !KINDS.has(kind)) throw new Error("invalid proposal or kind");

  await appDb().transaction(async (tx) => {
    const [proposal] = await tx
      .select()
      .from(labelAliasProposals)
      .where(eq(labelAliasProposals.id, id))
      .limit(1);
    if (proposal?.status !== "pending") return;
    await tx
      .insert(labelAliases)
      .values({ alias: proposal.label, kind, source: "admin" })
      .onConflictDoNothing();
    await tx
      .update(labelAliasProposals)
      .set({ status: "accepted", suggestedKind: kind, decidedAt: new Date() })
      .where(eq(labelAliasProposals.id, id));
  });
  revalidatePath("/admin/label-aliases");
}

export async function rejectProposalAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) throw new Error("invalid proposal");
  await appDb()
    .update(labelAliasProposals)
    .set({ status: "rejected", decidedAt: new Date() })
    .where(eq(labelAliasProposals.id, id));
  revalidatePath("/admin/label-aliases");
}
