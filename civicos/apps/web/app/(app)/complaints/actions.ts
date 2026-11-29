"use server";

import { redirect } from "next/navigation";
import { ApiError, apiConfigured, callApi } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const orNull = (v: string) => (v === "" ? null : v);

/** Stores the photo (if any) in the user's own folder, then submits. The database computes the suggestions. */
export async function submitComplaint(formData: FormData) {
  const session = await requireSession();
  const supabase = await createClient();
  // residents choose the municipality on the form; staff report into their own
  const resident = session.role === "citizen";
  const org = resident ? text(formData, "org") : session.orgId;
  const back: (msg: string) => never = (msg) =>
    redirect(`/complaints/new?${resident && org ? `org=${encodeURIComponent(text(formData, "org_slug"))}&` : ""}error=${encodeURIComponent(msg)}`);
  if (!org) back("Choose the municipality this problem is in.");

  const description = text(formData, "description");
  if (description.length < 10) back("Please describe the problem in at least 10 characters.");
  const lon = Number(text(formData, "lon"));
  const lat = Number(text(formData, "lat"));
  const hasPoint = text(formData, "lon") !== "" && Number.isFinite(lon) && Number.isFinite(lat);

  let photoPath: string | null = null;
  let photoNote = "";
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type) || photo.size > 5 * 1024 * 1024) {
      back("The photo must be a JPEG, PNG or WebP image under 5 MB.");
    }
    const ext = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
    const path = `${org}/${session.userId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("complaint-photos").upload(path, photo, { contentType: photo.type });
    if (error) photoNote = "&photo=failed"; // the report still goes through without the photo
    else photoPath = path;
  }

  const { data, error } = await supabase.rpc(resident ? "submit_complaint_to" : "submit_complaint", {
    ...(resident ? { p_org: org } : {}),
    p_category: orNull(text(formData, "category")),
    p_description: description,
    p_zone: orNull(text(formData, "zone")),
    p_lon: hasPoint ? lon : null,
    p_lat: hasPoint ? lat : null,
    p_photo_path: photoPath,
  });
  if (error || !data) back(error?.message ?? "The complaint could not be submitted.");
  const id = (data as { id: string }).id;

  // AI suggestions (category by meaning, duplicates, photo check). The report is already saved, so a failure here
  // only means the officer sees the rule-based suggestions alone.
  let aiNote = "";
  if (apiConfigured()) {
    try {
      await callApi(`/v1/complaints/${id}/analyse`, undefined, 45_000);
    } catch {
      aiNote = "&ai=failed";
    }
  }
  redirect(`/complaints/${id}?created=1${photoNote}${aiNote}`);
}

/** Officers re-run the AI analysis (for example after the photo or text changed, or if it failed on submission). */
export async function analyseComplaint(formData: FormData) {
  const session = await requireSession();
  const id = text(formData, "id");
  let q = "";
  if (session.role !== "city_admin" && session.role !== "dept_officer") q = "?error=" + encodeURIComponent("Only officers can re-run the analysis.");
  else if (!apiConfigured()) q = "?error=" + encodeURIComponent("The CivicOS API is not configured (CIVICOS_API_URL).");
  else {
    try {
      await callApi(`/v1/complaints/${id}/analyse`, undefined, 60_000);
    } catch (e) {
      q = "?error=" + encodeURIComponent(e instanceof ApiError ? e.message : "The analysis failed.");
    }
  }
  redirect(`/complaints/${id}${q}`);
}

/** Runs one workflow step. The database checks the role and the complaint's state. */
export async function complaintAction(formData: FormData) {
  await requireSession();
  const backTo = text(formData, "back");
  const supabase = await createClient();
  const id = text(formData, "id");
  const { error } = await supabase.rpc("complaint_action", {
    p_id: id,
    p_action: text(formData, "action"),
    p_note: orNull(text(formData, "note")),
    p_assignee: orNull(text(formData, "assignee")),
    p_severity: orNull(text(formData, "severity")),
    p_category: orNull(text(formData, "category")),
  });
  const base = backTo.startsWith("/") && !backTo.startsWith("//") ? backTo : `/complaints/${id}`;
  const sep = base.includes("?") ? "&" : "?";
  redirect(`${base}${error ? `${sep}error=${encodeURIComponent(error.message)}` : base === `/complaints/${id}` ? "" : `${sep}done=${encodeURIComponent(text(formData, "action"))}`}`);
}
