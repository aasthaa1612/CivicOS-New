"use client";
import "./page.css";
import React, { useState } from "react";
import Link from "next/link";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Card, ErrorNote, Field } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";

// The municipalities available on the platform
const MUNICIPALITIES = [
  { slug: "mumbai", name: "Brihanmumbai Municipal Corporation (Mumbai)" },
];

export default function JoinPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlError = searchParams.get("error");

  const [orgs] = useState(MUNICIPALITIES);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(urlError || null);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const form = new FormData(e.target);
    const slug = String(form.get("org") || "").trim();
    const fullName = String(form.get("full_name") || "").trim();
    const email = String(form.get("email") || "").trim().toLowerCase();
    const password = String(form.get("password") || "");

    if (!slug || !fullName || !email) {
      setError("All fields are required.");
      setSubmitting(false);
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      setSubmitting(false);
      return;
    }

    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, org_slug: slug } },
    });

    if (signUpError) {
      setError(signUpError.message);
      setSubmitting(false);
      return;
    }

    if (signUpData.session) {
      navigate("/complaints");
    } else {
      setError("Account created. Please check your email to confirm, then sign in.");
      setSubmitting(false);
    }
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold tracking-tight">Resident sign-up</h1>
      <p className="mt-1 text-sm text-muted">
        Create an account to report civic problems to your municipality and follow their progress.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <ErrorNote message={error || undefined} />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink">Municipality</span>
          <select
            name="org"
            required
            defaultValue="mumbai"
            className="w-full rounded-lg border border-line bg-raised px-3 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
          >
            {orgs.map((o) => (
              <option key={o.slug} value={o.slug}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <Field label="Your name" name="full_name" autoComplete="name" required />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          hint="At least 8 characters."
          required
        />
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? "Creating account..." : "Create account"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
