"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function fail(path: string, message: string): never {
  return redirect(`${path}?error=${encodeURIComponent(message)}`);
}

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) fail("/login", "Enter your email and password.");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) fail("/login", error.message);

  redirect("/dashboard");
}

// Registration and resident sign-up need the service-role key, so they run on the API (/v1/accounts/*):
// see app/(auth)/register/page.jsx and app/(auth)/join/page.jsx.

/** The invited person (already signed in from the invitation link) joins the organization that invited them. */
export async function acceptInvitation(fullName: string): Promise<{ ok: boolean; message?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_invitation", { p_full_name: fullName.trim() });
  return error ? { ok: false, message: error.message } : { ok: true };
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
