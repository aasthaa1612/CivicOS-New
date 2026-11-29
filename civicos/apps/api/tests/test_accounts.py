"""Account operations against a fake Supabase: the right calls, the right keys, and no orphan auth users."""
import json

import httpx
import pytest

from app import accounts

URL = "https://proj.supabase.co"


class FakeSupabase:
    def __init__(self, fail: dict[str, tuple[int, dict]] | None = None, orgs=None):
        self.calls: list[tuple[str, str, dict, dict]] = []
        self.fail = fail or {}
        self.orgs = orgs if orgs is not None else [{"id": "org-1"}]

    def __call__(self, req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content) if req.content else {}
        self.calls.append((req.method, req.url.path, body, dict(req.headers)))
        key = f"{req.method} {req.url.path}"
        if key in self.fail:
            code, j = self.fail[key]
            return httpx.Response(code, json=j)
        if key == "POST /auth/v1/admin/users":
            return httpx.Response(200, json={"id": "user-1"})
        if key == "GET /rest/v1/organizations":
            return httpx.Response(200, json=self.orgs)
        if key == "POST /auth/v1/admin/generate_link":
            return httpx.Response(200, json={"action_link": "https://proj.supabase.co/verify?t=1"})
        if req.method == "POST" and req.url.path == "/rest/v1/rpc/api_indicators":
            return httpx.Response(200, json={"status": 429, "error": "Too many requests"})
        return httpx.Response(201 if req.method == "POST" else 200, content=b"")

    def paths(self):
        return [f"{m} {p}" for m, p, _, _ in self.calls]


def admin(fake):
    return accounts.SupabaseAdmin(URL, "service-key", "anon-key", httpx.Client(transport=httpx.MockTransport(fake)))


def test_needs_service_key():
    with pytest.raises(accounts.AccountError) as e:
        accounts.SupabaseAdmin(URL, None, "anon", httpx.Client())
    assert e.value.status == 503


def test_register_creates_user_then_organization():
    fake = FakeSupabase()
    uid = accounts.register_organization(admin(fake), " BMC ", "Asha", " Asha@Gmail.com ", "Str0ng!pass", "mumbai")
    assert uid == "user-1"
    assert fake.paths() == ["POST /auth/v1/admin/users", "POST /rest/v1/rpc/register_organization"]
    assert fake.calls[0][2]["email"] == "asha@gmail.com" and fake.calls[0][2]["email_confirm"] is True
    assert fake.calls[1][2] == {"p_user_id": "user-1", "p_org_name": "BMC", "p_full_name": "Asha",
                                "p_email": "asha@gmail.com", "p_city": "mumbai"}
    assert fake.calls[1][3]["authorization"] == "Bearer service-key"


def test_register_failure_deletes_the_auth_user():
    fake = FakeSupabase(fail={"POST /rest/v1/rpc/register_organization": (400, {"message": "Plan limit reached"})})
    with pytest.raises(accounts.AccountError) as e:
        accounts.register_organization(admin(fake), "BMC", "Asha", "a@gmail.com", "Str0ng!pass", None)
    assert e.value.message == "Plan limit reached"
    assert fake.paths()[-1] == "DELETE /auth/v1/admin/users/user-1"


def test_register_reports_duplicate_email_without_creating_anything():
    fake = FakeSupabase(fail={"POST /auth/v1/admin/users": (422, {"msg": "A user with this email address has already been registered"})})
    with pytest.raises(accounts.AccountError, match="already been registered"):
        accounts.register_organization(admin(fake), "BMC", "Asha", "a@gmail.com", "Str0ng!pass", None)
    assert fake.paths() == ["POST /auth/v1/admin/users"]


@pytest.mark.parametrize("email,password", [("not-an-email", "Str0ng!pass"), ("a@gmail.com", "short")])
def test_register_validates_input_before_calling_supabase(email, password):
    fake = FakeSupabase()
    with pytest.raises(accounts.AccountError):
        accounts.register_organization(admin(fake), "BMC", "Asha", email, password, None)
    assert fake.calls == []


def test_join_creates_a_resident_of_no_single_municipality():
    fake = FakeSupabase()
    accounts.join_as_citizen(admin(fake), None, "Ravi", "r@outlook.com", "Str0ng!pass")
    assert fake.paths() == ["POST /auth/v1/admin/users", "POST /rest/v1/users"]
    assert fake.calls[-1][2] == {"id": "user-1", "organization_id": None, "role": "citizen", "full_name": "Ravi",
                                 "email": "r@outlook.com"}


def test_join_still_checks_a_municipality_if_one_is_sent():
    fake = FakeSupabase(orgs=[])
    with pytest.raises(accounts.AccountError) as e:
        accounts.join_as_citizen(admin(fake), "nowhere", "Ravi", "r@outlook.com", "Str0ng!pass")
    assert e.value.status == 404 and "POST /auth/v1/admin/users" not in fake.paths()


def test_resident_without_municipality_is_a_valid_user():
    from app.auth import in_organization, user_from_claims
    u = user_from_claims({"sub": "u1", "app_metadata": {"org_id": None, "role": "citizen"}})
    assert u.org_id == "" and u.role == "citizen"
    scoped = in_organization(u, "org-7")
    assert scoped.org_id == "org-7" and scoped.claims["app_metadata"] == {"org_id": "org-7", "role": "citizen"}
    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        user_from_claims({"sub": "u2", "app_metadata": {"org_id": None, "role": "field_worker"}})


def test_add_member_rejects_unknown_role_and_uses_callers_org():
    fake = FakeSupabase()
    with pytest.raises(accounts.AccountError):
        accounts.add_team_member(admin(fake), "org-9", "Sam", "s@mcgm.gov.in", "Str0ng!pass", "city_admin", None)
    accounts.add_team_member(admin(fake), "org-9", "Sam", "s@mcgm.gov.in", "Str0ng!pass", "field_worker", "")
    row = fake.calls[-1][2]
    assert row["organization_id"] == "org-9" and row["role"] == "field_worker" and row["department_id"] is None


def test_invite_records_as_the_admin_then_emails():
    fake = FakeSupabase()
    out = accounts.invite_member(admin(fake), "admin-token", "n@gmail.com", "dept_officer", None, "https://site/auth/accept")
    assert out["link"] is None and "emailed" in out["message"]
    rec = fake.calls[0]
    assert rec[1] == "/rest/v1/rpc/invitation_create"
    assert rec[3]["authorization"] == "Bearer admin-token" and rec[3]["apikey"] == "anon-key"   # runs as the user
    assert fake.calls[1][1] == "/auth/v1/invite"


def test_invite_falls_back_to_a_link_when_email_fails():
    fake = FakeSupabase(fail={"POST /auth/v1/invite": (429, {"msg": "Email rate limit exceeded"})})
    out = accounts.invite_member(admin(fake), "t", "n@gmail.com", "dept_officer", None, "https://site/auth/accept")
    assert out["link"].startswith("https://") and "rate limit" in out["message"]
    assert fake.calls[-1][2]["type"] == "invite"


def test_indicators_passes_status_through():
    code, body = accounts.indicators(admin(FakeSupabase()), "civ_key", None, None, None)
    assert code == 429 and body == {"error": "Too many requests"}


@pytest.mark.parametrize("email,ok", [("x@gmail.com", True), ("X@Outlook.com", True), ("x@hotmail.com", True),
                                      ("officer@mcgm.gov.in", True), ("x@bmc.nic.in", True), ("x@company.com", False),
                                      ("x@gmail.co", False), ("not-an-email", False), ("x@gov.in.evil.com", False)])
def test_email_rule(email, ok):
    assert (accounts.email_problem(email) is None) is ok


@pytest.mark.parametrize("password,ok", [("Str0ng!pass", True), ("Aa1!aaaa", True), ("Aa1!aaa", False),
                                         ("aa1!aaaa", False), ("AA1!AAAA", False), ("Aa!aaaaa", False), ("Aa1aaaaa", False)])
def test_password_rule(password, ok):
    assert (accounts.password_problem(password) is None) is ok
