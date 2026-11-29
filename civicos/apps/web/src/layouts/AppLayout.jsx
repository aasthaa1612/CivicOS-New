import React from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/logo";
import { SidebarNav } from "@/components/sidebar";
import { Badge } from "@/components/ui";
import { navFor, ROLE_LABEL } from "@/lib/permissions";
import { useAuth, supabase } from "@/src/context/AuthContext";

export default function AppLayout() {
  const { role, fullName, orgId, signOut, loading } = useAuth();
  const [org, setOrg] = React.useState(null);
  const navigate = useNavigate();

  React.useEffect(() => {
    if (!loading && !role) {
      navigate("/login");
    }
  }, [loading, role, navigate]);

  React.useEffect(() => {
    if (orgId) {
      supabase
        .from("organizations")
        .select("name, plan_code")
        .eq("id", orgId)
        .maybeSingle()
        .then(({ data }) => setOrg(data));
    }
  }, [orgId]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-base text-muted">
        Loading CivicOS...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-panel px-3 py-5 md:flex print:!hidden">
        <div className="px-3 pb-6">
          <Logo />
        </div>
        <SidebarNav items={navFor(role || "resident")} />

        <div className="mt-auto border-t border-line px-3 pt-4">
          <p className="truncate text-sm font-medium">{fullName}</p>
          <p className="truncate text-xs text-muted">{ROLE_LABEL[role] || "Member"}</p>
          <button
            onClick={async () => {
              await signOut();
              navigate("/login");
            }}
            className="mt-3 inline-flex items-center gap-2 text-xs text-muted hover:text-ink cursor-pointer"
          >
            <LogOut className="size-3.5" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-panel/80 px-6 backdrop-blur-md print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate text-sm font-medium">{org?.name ?? "Organization"}</span>
            <Badge tone="accent">{org?.plan_code ?? "free"}</Badge>
          </div>
          <Badge>Published data only</Badge>
        </header>
        <main className="flex-1 px-6 py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
