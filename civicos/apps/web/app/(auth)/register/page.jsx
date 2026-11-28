"use client";
import "./page.css";
import React, { useState } from "react";
import Link from "next/link";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Card, ErrorNote, Field } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";

export default function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlError = searchParams.get("error");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(urlError || null);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const form = new FormData(e.target);
    const orgName = String(form.get("org_name") || "").trim();
    const fullName = String(form.get("full_name") || "").trim();
    const email = String(form.get("email") || "").trim().toLowerCase();
    const password = String(form.get("password") || "");
    const city = form.get("city") === "mumbai" ? "mumbai" : null;

    if (!orgName || !fullName || !email) {
      setError("All fields are required.");
      setSubmitting(false);
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      setSubmitting(false);
      return;
    }

    // Sign up the user
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, org_name: orgName, city: city } },
    });

    if (signUpError) {
      setError(signUpError.message);
      setSubmitting(false);
      return;
    }

    // If we got a session, the user is auto-confirmed — try registering the org
    if (signUpData.session) {
      const { error: rpcError } = await supabase.rpc("register_organization", {
        p_user_id: signUpData.user.id,
        p_org_name: orgName,
        p_full_name: fullName,
        p_email: email,
        p_city: city,
      });

      if (rpcError) {
        setError(rpcError.message);
        setSubmitting(false);
        return;
      }

      navigate("/dashboard");
    } else {
      setError("Account created. Please check your email to confirm, then sign in.");
      setSubmitting(false);
    }
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold tracking-tight">Register a municipality</h1>
      <p className="mt-1 text-sm text-muted">
        Creates an isolated workspace on the Free plan. You become its City Administrator.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <ErrorNote message={error || undefined} />
        <Field label="Organization name" name="org_name" placeholder="Brihanmumbai Municipal Corporation" required />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink">City dataset</span>
          <select
            name="city"
            defaultValue="mumbai"
            className="w-full rounded-lg border border-line bg-raised px-3 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
          >
            <option value="mumbai">Mumbai: published BMC figures, 2016 to 2025</option>
            <option value="">None: start with an empty workspace</option>
          </select>
          <span className="mt-1 block text-xs text-muted">
            CivicOS loads only published data. It never generates sample data.
          </span>
        </label>
        <Field label="Your name" name="full_name" autoComplete="name" required />
        <Field label="Work email" name="email" type="email" autoComplete="email" required />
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
          {submitting ? "Creating..." : "Create workspace"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        Already registered?{" "}
        <Link href="/login" className="text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
