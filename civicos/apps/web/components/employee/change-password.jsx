"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { passwordProblem } from "@/lib/validation";
import { PasswordField } from "@/components/password-field";

const input = "w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none";

/** Employees replace the temporary password their administrator set. Supabase Auth stores only a bcrypt hash. */
export function ChangePassword() {
  const [state, setState] = useState({ busy: false, ok: null, error: null });

  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password") ?? "");
    const problem = passwordProblem(password);
    if (problem) return setState({ busy: false, ok: null, error: problem });
    if (password !== String(form.get("confirm") ?? "")) return setState({ busy: false, ok: null, error: "The two passwords do not match." });
    setState({ busy: true, ok: null, error: null });
    const { error } = await supabase.auth.updateUser({ password });
    if (error) setState({ busy: false, ok: null, error: error.message });
    else { e.target.reset?.(); setState({ busy: false, ok: "Password changed. Use it next time you sign in.", error: null }); }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-line bg-panel p-5 text-sm">
      <h2 className="font-medium">Change password</h2>
      <p className="text-xs text-muted">Choose a new password. If an administrator created your account, replace the temporary password here.</p>
      <PasswordField label="" placeholder="New password" compact/>
      <input name="confirm" type="password" autoComplete="new-password" minLength={8} required placeholder="Repeat the new password" className={input}/>
      {state.error ? <p role="alert" className="text-xs text-danger">{state.error}</p> : null}
      {state.ok ? <p role="status" className="text-xs text-accent">{state.ok}</p> : null}
      <button type="submit" disabled={state.busy} className="inline-flex items-center justify-center rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-50">
        {state.busy ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
