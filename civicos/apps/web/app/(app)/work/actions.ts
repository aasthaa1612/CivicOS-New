"use server";

import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const orNull = (v: string) => (v === "" ? null : v);

// the same buttons work for both kinds of work; each goes to its own workflow, which checks role and state
const COMPLAINT = new Set(["assign", "start", "resolve", "verify", "reopen"]);
const TASK: Record<string, string> = { assign: "reassign", start: "start", complete: "complete", cancel: "cancel", reopen: "reopen" };

/** One step on a work item from the Work page: a resident complaint or an internal work order. */
export async function workAction(formData: FormData) {
  await requireSession();
  const supabase = await createClient();
  const kind = text(formData, "kind");
  const action = text(formData, "action");
  const raw = text(formData, "back");
  const back = raw.startsWith("/work") ? raw : "/work";
  const sep = back.includes("?") ? "&" : "?";

  let error: { message: string } | null = null;
  if (kind === "complaint" && COMPLAINT.has(action)) {
    ({ error } = await supabase.rpc("complaint_action", {
      p_id: text(formData, "id"), p_action: action, p_note: orNull(text(formData, "note")),
      p_assignee: orNull(text(formData, "assignee")), p_severity: orNull(text(formData, "severity")),
      p_category: orNull(text(formData, "category")),
    }));
  } else if (kind === "task" && TASK[action]) {
    ({ error } = await supabase.rpc("task_action", {
      p_id: text(formData, "id"), p_action: TASK[action], p_assignee: orNull(text(formData, "assignee")),
    }));
  } else {
    error = { message: "Unknown action." };
  }
  redirect(`${back}${sep}${error ? `error=${encodeURIComponent(error.message)}` : `done=${encodeURIComponent(action)}`}`);
}
