import { ChangePassword } from "@/components/employee/change-password";
import { requireSession } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Account" };

/** The one place, for every role, to see your account and change your password. */
export default async function AccountPage() {
  const session = await requireSession();
  const supabase = await createClient();
  const org = session.orgId
    ? (await supabase.from("organizations").select("name").eq("id", session.orgId).maybeSingle()).data
    : null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account</h1>
        <p className="mt-1 text-sm text-muted">Your details and password.</p>
      </div>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-line bg-panel p-5 text-sm">
          <h2 className="font-medium">Details</h2>
          <dl className="mt-3 grid grid-cols-[7rem_1fr] gap-y-1.5">
            <dt className="text-muted">Name</dt><dd>{session.fullName}</dd>
            <dt className="text-muted">Email</dt><dd className="break-all">{session.email}</dd>
            <dt className="text-muted">Role</dt><dd>{ROLE_LABEL[session.role] ?? session.role}</dd>
            <dt className="text-muted">Municipality</dt><dd>{org?.name ?? (session.role === "citizen" ? "Any (chosen on each complaint)" : "—")}</dd>
          </dl>
          <p className="mt-4 text-xs text-faint">Passwords are stored by Supabase Auth as salted bcrypt hashes; nobody, including administrators, can read them.</p>
        </div>
        <ChangePassword/>
      </section>
    </div>
  );
}
