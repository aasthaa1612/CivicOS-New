"use client";
import "./page.css";
import React, { useState } from "react";
import Link from "next/link";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Card, ErrorNote, Field } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { emailProblem, passwordProblem } from "@/lib/validation";
import { PasswordField } from "@/components/password-field";
import { publicApi } from "@/lib/api";

export default function JoinPage() {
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
    const fullName = String(form.get("full_name") || "").trim();
    const email = String(form.get("email") || "").trim().toLowerCase();
    const password = String(form.get("password") || "");

    if (!fullName || !email) {
      setError("All fields are required.");
      setSubmitting(false);
      return;
    }
    const problem = emailProblem(email) ?? passwordProblem(password);
    if (problem) {
      setError(problem);
      setSubmitting(false);
      return;
    }

    // The API creates the account inside the chosen municipality; then sign in here.
    try {
      await publicApi("POST", "/v1/accounts/join", { full_name: fullName, email, password });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      navigate(`/login?error=${encodeURIComponent("Account created. Please sign in.")}`);
      return;
    }
    navigate("/complaints");
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold tracking-tight">Resident sign-up</h1>
      <p className="mt-1 text-sm text-muted">
        Create one account to report civic problems to any municipality on CivicOS and follow their progress. You choose the municipality when you report a problem.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <ErrorNote message={error || undefined} />
        <Field label="Your name" name="full_name" autoComplete="name" required />
        <Field label="Email" name="email" type="email" autoComplete="email" required hint="Gmail, Outlook, Hotmail, Live, Yahoo or iCloud (or an official .gov.in address)." />
        <PasswordField />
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
