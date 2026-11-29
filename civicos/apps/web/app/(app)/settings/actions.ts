"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { callApi } from "@/lib/api";
import { emailProblem, passwordProblem } from "@/lib/validation";
import { createClient } from "@/lib/supabase/server";

const ROLES = ["dept_officer", "field_worker"];

/** A City Administrator adds a staff account to their own organization. The plan's seat limit is enforced by the database. */
export async function addTeamMember(formData: FormData) {
  const session = await requireSession();
  // the Employees page and Settings -> Team both use this form; return to whichever sent it
  const from = String(formData.get("back") ?? "") === "/employees" ? "/employees" : "/settings";
  const back: (key: "error" | "added", msg: string) => never = (key, msg) =>
    redirect(`${from}?${from === "/employees" && key === "error" ? "tab=add&" : ""}${key}=${encodeURIComponent(msg)}${from === "/settings" ? "#team" : ""}`);
  if (session.role !== "city_admin") back("error", "Only a City Administrator can add team members.");

  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "");
  if (!fullName || !email) back("error", "Name and email are required.");
  const problem = emailProblem(email) ?? passwordProblem(password);
  if (problem) back("error", problem);
  if (!ROLES.includes(role)) back("error", "Choose a role.");

  // created by the API, which holds the service-role key
  let message = "";
  try {
    ({ message } = await callApi<{ message: string }>("/v1/team/members", {
      full_name: fullName, email, password, role, department: String(formData.get("department") ?? "") || null,
    }));
  } catch (e) {
    back("error", e instanceof Error ? e.message : "Could not create the account.");
  }
  back("added", message);
}

/**
 * Invites someone by email with a role and department. The database records the invitation (and checks the plan's
 * seat limit, counting pending invitations); Supabase sends the email. If the email cannot be sent (Supabase's built-in
 * mailer allows only a few an hour) the administrator gets a one-time link to share instead.
 */
export async function inviteMember(formData: FormData) {
  const session = await requireSession();
  const back: (key: "error" | "added", msg: string, link?: string | null) => never = (key, msg, link) =>
    redirect(`/settings?${key}=${encodeURIComponent(msg)}${link ? `&link=${encodeURIComponent(link)}` : ""}#team`);
  if (session.role !== "city_admin") back("error", "Only a City Administrator can invite people.");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "");
  const department = String(formData.get("department") ?? "") || null;

  let out: { message: string; link: string | null } = { message: "", link: null };
  try {
    out = await callApi("/v1/team/invite", {
      email, role, department, redirect_to: `${window.location.origin}/auth/accept`,
    });
  } catch (e) {
    back("error", e instanceof Error ? e.message : "Could not send the invitation.");
  }
  back("added", out.message, out.link);
}

export async function revokeInvitation(formData: FormData) {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc("invitation_revoke", { p_id: String(formData.get("id") ?? "") });
  redirect(`/settings?${error ? `error=${encodeURIComponent(error.message)}` : "added=Invitation%20revoked."}#team`);
}

/** Puts a member in a department; officers then see only that department's complaints and tasks. */
export async function setMemberDepartment(formData: FormData) {
  const session = await requireSession();
  const from = String(formData.get("back") ?? "") === "/employees" ? "/employees" : "/settings";
  const go = (key: "error" | "added", msg: string): never => redirect(`${from}?${key}=${encodeURIComponent(msg)}`);
  if (session.role !== "city_admin") go("error", "Only a City Administrator can change departments.");
  const supabase = await createClient();
  const { error } = await supabase.from("users")
    .update({ department_id: String(formData.get("department") ?? "") || null })
    .eq("id", String(formData.get("id") ?? ""));
  if (error) go("error", error.message);
  go("added", "Department updated. It applies from the member's next sign-in.");
}

/** Test-mode plan switch: no payment provider is connected, and the database records the change as test mode. */
export async function changePlan(formData: FormData) {
  await requireSession();
  const supabase = await createClient();
  const { error } = await supabase.rpc("change_plan", { p_plan: String(formData.get("plan") ?? "") });
  redirect(`/settings?${error ? `error=${encodeURIComponent(error.message)}` : "added=" + encodeURIComponent("Plan changed (test mode: no payment was taken).")}#plan`);
}

export type KeyState = { key?: string; error?: string };

/** Creates an API key and returns it once. Only its hash is stored, so it cannot be shown again. */
export async function createApiKey(_prev: KeyState, formData: FormData): Promise<KeyState> {
  await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_api_key", { p_name: String(formData.get("name") ?? "") });
  if (error || !data) return { error: error?.message ?? "Could not create the key." };
  return { key: (data as { key: string }).key };
}

export async function revokeApiKey(formData: FormData) {
  await requireSession();
  const supabase = await createClient();
  await supabase.rpc("revoke_api_key", { p_id: String(formData.get("id") ?? "") });
  redirect("/settings#api");
}
