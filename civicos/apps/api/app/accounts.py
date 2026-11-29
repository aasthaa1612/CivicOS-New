"""Account operations that need Supabase's service-role key: registering a municipality, resident sign-up, adding and
inviting staff, and the public data API. The key never leaves the server; the browser calls these endpoints instead.

Everything goes through Supabase's own HTTP APIs (Auth admin + PostgREST), mirroring what the Next.js server actions
did, so the database functions, triggers and plan limits behave exactly the same.
"""
from __future__ import annotations

import re
from typing import Any

import httpx

TIMEOUT = 20.0
STAFF_ROLES = ("dept_officer", "field_worker")


class AccountError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message, self.status = message, status


def _message(r: httpx.Response) -> str:
    try:
        j = r.json()
    except ValueError:
        return r.text[:200] or f"HTTP {r.status_code}"
    if isinstance(j, dict):
        for k in ("msg", "message", "error_description", "error"):
            if isinstance(j.get(k), str) and j[k]:
                return j[k]
    return f"HTTP {r.status_code}"


class SupabaseAdmin:
    def __init__(self, url: str, service_key: str | None, anon_key: str, client: httpx.Client):
        if not service_key:
            raise AccountError("The server is missing SUPABASE_SERVICE_ROLE_KEY, so accounts cannot be created.", 503)
        self.url, self.key, self.anon, self.http = url.rstrip("/"), service_key, anon_key, client

    def _h(self, token: str | None = None, **extra: str) -> dict[str, str]:
        """Service-role headers, or the signed-in user's own token (so RLS and auth.uid() apply)."""
        return {"apikey": self.anon if token else self.key, "authorization": f"Bearer {token or self.key}",
                "content-type": "application/json", **extra}

    def _call(self, method: str, path: str, *, token: str | None = None, ok: tuple[int, ...] = (200, 201, 204),
              headers: dict[str, str] | None = None, **kw: Any) -> Any:
        try:
            r = self.http.request(method, f"{self.url}{path}", headers={**self._h(token), **(headers or {})},
                                  timeout=TIMEOUT, **kw)
        except httpx.HTTPError as e:
            raise AccountError("Supabase could not be reached. Try again.", 503) from e
        if r.status_code not in ok:
            raise AccountError(_message(r), 400 if r.status_code < 500 else 502)
        return r.json() if r.content else None

    # --- auth admin ---------------------------------------------------------------------------------------------
    def create_user(self, email: str, password: str, full_name: str) -> str:
        u = self._call("POST", "/auth/v1/admin/users", json={
            "email": email, "password": password, "email_confirm": True, "user_metadata": {"full_name": full_name}})
        return u["id"]

    def delete_user(self, user_id: str) -> None:
        try:
            self._call("DELETE", f"/auth/v1/admin/users/{user_id}")
        except AccountError:
            pass  # best effort clean-up; the original error is what the caller reports

    def invite(self, email: str, redirect_to: str) -> str | None:
        """Sends the invitation email; returns None, or the reason it could not be sent."""
        try:
            self._call("POST", "/auth/v1/invite", params={"redirect_to": redirect_to}, json={"email": email})
            return None
        except AccountError as e:
            return e.message

    def action_link(self, kind: str, email: str, redirect_to: str) -> str | None:
        try:
            j = self._call("POST", "/auth/v1/admin/generate_link",
                           json={"type": kind, "email": email, "redirect_to": redirect_to})
        except AccountError:
            return None
        return (j or {}).get("action_link") or ((j or {}).get("properties") or {}).get("action_link")

    # --- database (PostgREST) ------------------------------------------------------------------------------------
    def rpc(self, fn: str, args: dict[str, Any], token: str | None = None) -> Any:
        return self._call("POST", f"/rest/v1/rpc/{fn}", json=args, token=token)

    def insert(self, table: str, row: dict[str, Any]) -> None:
        self._call("POST", f"/rest/v1/{table}", json=row, headers={"prefer": "return=minimal"})

    def select(self, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
        return self._call("GET", f"/rest/v1/{table}", params=params)


# ---------------------------------------------------------------------------------------------------------------
# Same rules as apps/web/lib/validation.ts
ALLOWED_EMAIL_DOMAINS = ("gmail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com")
ALLOWED_EMAIL_SUFFIXES = (".gov.in", ".nic.in")       # official addresses for municipal staff
_EMAIL = re.compile(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$")


def email_problem(email: str) -> str | None:
    email = email.strip().lower()
    if len(email) > 254 or not _EMAIL.match(email):
        return "Enter a valid email address."
    domain = email.rsplit("@", 1)[1]
    if domain in ALLOWED_EMAIL_DOMAINS or domain.endswith(ALLOWED_EMAIL_SUFFIXES):
        return None
    return "Use a Gmail, Outlook, Hotmail, Live, Yahoo or iCloud address (or an official .gov.in / .nic.in address)."


def password_problem(p: str) -> str | None:
    if len(p) > 72:
        return "Use at most 72 characters."
    if any(ch.isspace() for ch in p):
        return "The password cannot contain spaces."
    missing = [label for ok, label in (
        (len(p) >= 8, "at least 8 characters"),
        (bool(re.search(r"[A-Z]", p)), "an uppercase letter"),
        (bool(re.search(r"[a-z]", p)), "a lowercase letter"),
        (bool(re.search(r"\d", p)), "a number"),
        (bool(re.search(r"[^A-Za-z0-9\s]", p)), "a special character"),
    ) if not ok]
    return f"The password needs: {', '.join(missing)}." if missing else None


def _clean(email: str, password: str | None = None) -> str:
    problem = email_problem(email) or (password_problem(password) if password is not None else None)
    if problem:
        raise AccountError(problem)
    return email.strip().lower()


def _user_with_row(sb: SupabaseAdmin, email: str, password: str, full_name: str, write_row: Any) -> str:
    """Creates the auth user, then its database row; never leaves an orphan auth user behind."""
    user_id = sb.create_user(email, password, full_name)
    try:
        write_row(user_id)
    except AccountError:
        sb.delete_user(user_id)
        raise
    return user_id


def register_organization(sb: SupabaseAdmin, org_name: str, full_name: str, email: str, password: str,
                          city: str | None) -> str:
    org_name, full_name = org_name.strip(), full_name.strip()
    if not org_name or not full_name:
        raise AccountError("All fields are required.")
    email = _clean(email, password)
    return _user_with_row(sb, email, password, full_name, lambda uid: sb.rpc("register_organization", {
        "p_user_id": uid, "p_org_name": org_name, "p_full_name": full_name, "p_email": email,
        "p_city": "mumbai" if city == "mumbai" else None}))


def list_organizations(sb: SupabaseAdmin) -> list[dict[str, str]]:
    """Active municipalities a resident can join: slug and name only."""
    return sb.select("organizations", {"select": "slug,name", "status": "eq.active", "order": "name"})


def join_as_citizen(sb: SupabaseAdmin, slug: str | None, full_name: str, email: str, password: str) -> str:
    """Resident sign-up. Residents belong to no single municipality: they choose one on each complaint. A slug is still
    accepted from older clients and is checked, but the account is not tied to it."""
    full_name = full_name.strip()
    if not full_name:
        raise AccountError("All fields are required.")
    email = _clean(email, password)
    if slug and slug.strip():
        if not sb.select("organizations", {"select": "id", "slug": f"eq.{slug.strip()}", "status": "eq.active"}):
            raise AccountError("That municipality was not found.", 404)
    return _user_with_row(sb, email, password, full_name, lambda uid: sb.insert("users", {
        "id": uid, "organization_id": None, "role": "citizen", "full_name": full_name, "email": email}))


def add_team_member(sb: SupabaseAdmin, org_id: str, full_name: str, email: str, password: str, role: str,
                    department: str | None) -> str:
    full_name = full_name.strip()
    if not full_name:
        raise AccountError("Name and email are required.")
    if role not in STAFF_ROLES:
        raise AccountError("Choose a role.")
    email = _clean(email, password)
    _user_with_row(sb, email, password, full_name, lambda uid: sb.insert("users", {
        "id": uid, "organization_id": org_id, "role": role, "full_name": full_name, "email": email,
        "department_id": department or None}))
    return f"{full_name} can now sign in with the password you set."


def invite_member(sb: SupabaseAdmin, user_token: str, email: str, role: str, department: str | None,
                  redirect_to: str) -> dict[str, str | None]:
    email = _clean(email)
    # recorded as the administrator, so the database checks their role and the plan's seat limit
    sb.rpc("invitation_create", {"p_email": email, "p_role": role, "p_department": department or None}, token=user_token)
    failed = sb.invite(email, redirect_to)
    if failed is None:
        return {"message": f"Invitation emailed to {email}. It is valid for 7 days.", "link": None}
    # the email could not be sent (rate limit, or the address already has an account): give the admin a link instead
    link = sb.action_link("magiclink" if "already" in failed.lower() else "invite", email, redirect_to)
    if not link:
        raise AccountError(f"The invitation was recorded but no email or link could be made: {failed}")
    return {"message": f"The email could not be sent ({failed}). Share this one-time link with {email} instead:",
            "link": link}


def indicators(sb: SupabaseAdmin, key: str, metric: str | None, year: int | None, ward: str | None) -> tuple[int, dict]:
    data = sb.rpc("api_indicators", {"p_key": key, "p_metric": metric, "p_year": year, "p_ward": ward})
    if not isinstance(data, dict):
        raise AccountError("The request could not be processed", 500)
    body = dict(data)
    return int(body.pop("status", 200)), body
