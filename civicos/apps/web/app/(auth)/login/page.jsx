"use client";
import "./page.css";
import React, { useState } from "react";
import Link from "next/link";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Card, ErrorNote, Field } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";

export default function LoginPage() {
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
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");

    if (!email || !password) {
      setError("Enter your email and password.");
      setSubmitting(false);
      return;
    }

    const { data: signedIn, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      setError(signInError.message);
      setSubmitting(false);
      return;
    }

    const role = signedIn?.user?.app_metadata?.role;
    navigate(role === "field_worker" ? "/employee" : role === "dept_officer" ? "/work?who=me" : role === "citizen" ? "/complaints" : "/dashboard");
  }

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold tracking-tight">Sign in</h1>
      <p className="mt-1 text-sm text-muted">Access your municipality&apos;s workspace.</p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <ErrorNote message={error || undefined} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? "Signing in..." : "Sign in"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        New municipality?{" "}
        <Link href="/register" className="text-accent hover:underline">
          Register an organization
        </Link>
      </p>
      <p className="mt-2 text-center text-sm text-muted">
        Resident?{" "}
        <Link href="/join" className="text-accent hover:underline">
          Create an account to report a problem
        </Link>
      </p>
    </Card>
  );
}
