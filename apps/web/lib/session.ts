import { redirect } from "next/navigation";
import { auth } from "@/auth";

export async function currentUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

/** Server-side gate for account pages. Sends signed-out visitors to sign-in and back again afterwards. */
export async function requireUserId(returnTo: string): Promise<string> {
  const id = await currentUserId();
  if (!id) redirect(`/sign-in?callbackUrl=${encodeURIComponent(returnTo)}`);
  return id;
}
