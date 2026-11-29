import { supabase } from "./supabase/client";
import { redirect } from "next/navigation";

export type Role = "super_admin" | "city_admin" | "dept_officer" | "field_worker" | "citizen";

export type Session = {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  orgId: string;
  departmentId: string | null;
  accessToken: string;
};

/**
 * The signed-in user's identity, from their Supabase session. Role, organization and department are set in the
 * token's app_metadata by the database (the claims trigger on public.users), so they cannot be changed by the user.
 * Without a session, or with an account not yet linked to an organization, it sends the user to sign in.
 */
export async function requireSession(): Promise<Session> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) redirect("/login");
  const meta = (session!.user.app_metadata ?? {}) as Record<string, unknown>;
  // staff belong to one municipality; residents to none (they choose one on each complaint)
  if (!meta.role || (!meta.org_id && meta.role !== "citizen")) {
    await supabase.auth.signOut();
    redirect(`/login?error=${encodeURIComponent("This account is not linked to a municipality yet.")}`);
  }
  const user = session!.user;
  return {
    userId: user.id,
    email: user.email ?? "",
    fullName: String(user.user_metadata?.full_name ?? user.email ?? ""),
    role: meta.role as Role,
    orgId: meta.org_id ? String(meta.org_id) : "",
    departmentId: (meta.department_id as string | null) ?? null,
    accessToken: session!.access_token,
  };
}
