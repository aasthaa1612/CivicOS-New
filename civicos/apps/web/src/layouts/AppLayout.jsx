import React from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/logo";
import { SidebarNav } from "@/components/sidebar";
import { Badge } from "@/components/ui";
import { canAccess, navFor, ROLE_LABEL } from "@/lib/permissions";
import { useAuth, supabase } from "@/src/context/AuthContext";

export default function AppLayout() {
  const { role, fullName, orgId, signOut, loading } = useAuth();
  const [org, setOrg] = React.useState(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const allowed = !role || canAccess(role, pathname);

  React.useEffect(() => {
    if (!loading && !role) {
      navigate("/login");
    }
  }, [loading, role, navigate]);

  // Each role sees only its own pages (residents: dashboard, their complaints, the assistant). The database's Row
  // Level Security protects the data itself; this keeps people off pages that are not meant for them.
  React.useEffect(() => {
    if (!loading && role && !allowed) {
      navigate("/dashboard", { replace: true });
    }
  }, [loading, role, allowed, navigate]);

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

  if (loading || !allowed) {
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
        <SidebarNav items={navFor(role || "citizen")} />

        <div className="mt-auto border-t border-line px-3 pt-4">
          <Link to="/account" className="group block rounded-lg" title="Account and password">
            <p className="truncate text-sm font-medium group-hover:text-accent">{fullName}</p>
            <p className="truncate text-xs text-muted">{ROLE_LABEL[role] || "Member"} · Account</p>
          </Link>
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
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-line bg-panel/80 px-4 backdrop-blur-md md:px-6 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate text-sm font-medium">{orgId ? org?.name ?? "Organization" : "CivicOS for residents"}</span>
            {orgId ? <Badge tone="accent">{org?.plan_code ?? "free"}</Badge> : <Badge>Resident</Badge>}
          </div>
          <span className="hidden sm:inline-flex"><Badge>Published data only</Badge></span>
          <button
            onClick={async () => {
              await signOut();
              navigate("/login");
            }}
            className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink md:hidden"
          >
            <LogOut className="size-3.5" aria-hidden="true" /> Sign out
          </button>
        </header>
        {/* Phones and small tablets: the sidebar is hidden, so the same links scroll across under the header */}
        <nav aria-label="Main" className="sticky top-14 z-10 flex gap-1 overflow-x-auto border-b border-line bg-panel/95 px-3 py-2 backdrop-blur-md md:hidden print:hidden">
          {navFor(role || "citizen").map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                to={item.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-sm ${active ? "bg-accent-soft font-medium text-accent" : "text-muted hover:text-ink"}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <main className="flex-1 px-4 py-6 md:px-6 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
