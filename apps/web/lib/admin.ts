import { notFound } from "next/navigation";
import { auth } from "@/auth";

/** Admin emails come from ADMIN_EMAILS (comma-separated). Nothing is hard-coded. */
export function adminEmails(env: string | undefined = process.env.ADMIN_EMAILS): Set<string> {
  return new Set(
    (env ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdminEmail(email: string | null | undefined, env?: string): boolean {
  if (!email) return false;
  return adminEmails(env).has(email.trim().toLowerCase());
}

/** Admin pages answer 404 to everyone else, so their existence is not revealed. */
export async function requireAdmin(): Promise<string> {
  const session = await auth();
  const email = session?.user?.email;
  if (!isAdminEmail(email)) notFound();
  return email as string;
}
