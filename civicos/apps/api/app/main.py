"""CivicOS API: the Python backend. The AI layer (RAG ingestion, retrieval, the hybrid assistant) and the operations
models (water, waste, traffic: training, route planning, simulation). Run: uvicorn app.main:app --reload"""
from typing import Any

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from . import __version__
from . import accounts
from . import environment as env
from . import traffic_live
from .assistant.orchestrator import answer_question
from .auth import User, current_officer, current_user, in_organization
from .config import Settings, get_settings
from .data import SqlData
from .db import as_user, get_engine
from .ops import jobs as ops_jobs
from .ops import runner
from .complaints import ai as complaint_ai
from .providers import ProviderError, get_chat_model, get_embedder, get_reranker, get_vision
from .rag.ingest import IngestError, embed_missing, ingest, sync_vector_store
from .rag.vectorstore import VectorStoreError, get_vector_store

app = FastAPI(title="CivicOS API", version=__version__,
              description="AI layer of CivicOS: document ingestion, semantic retrieval, the hybrid assistant, and the "
                          "water, waste and traffic models.")
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins,
                   allow_origin_regex=get_settings().cors_origin_regex or None, allow_methods=["*"],
                   allow_headers=["authorization", "content-type"])
app.add_middleware(GZipMiddleware, minimum_size=2048)  # map data and live feeds are large JSON


@app.exception_handler(DBAPIError)
def db_error(_: Request, exc: DBAPIError) -> JSONResponse:
    """Errors the database raises on purpose (P0001: plan limits, permissions) are shown; others are not leaked."""
    orig = getattr(exc, "orig", None)
    code = getattr(orig, "sqlstate", None)
    if code == "P0001":
        diag = getattr(orig, "diag", None)
        return JSONResponse({"detail": (diag.message_primary if diag else None) or str(orig)}, 400)
    if code == "42501":  # insufficient_privilege / RLS violation
        return JSONResponse({"detail": "You do not have permission to do this."}, 403)
    return JSONResponse({"detail": "Database error."}, 500)


def bearer(authorization: str = Header()) -> str:
    return authorization.split(" ", 1)[1].strip()


# ---------------------------------------------------------------------------------------------------------------
@app.get("/health")
def health(settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    db = "ok"
    try:
        with get_engine().connect() as conn:
            conn.execute(text("select 1"))
    except Exception:  # noqa: BLE001 - health reports, never raises
        db = "unreachable"
    try:
        store = get_vector_store()
        vectors = {"store": "qdrant", "status": store.status()} if store else {"store": "pgvector", "status": db}
    except VectorStoreError as e:
        vectors = {"store": "qdrant", "status": str(e)}
    return {"status": "ok" if db == "ok" else "degraded", "version": __version__, "database": db, "vectors": vectors,
            "llm": settings.gemini_model if settings.gemini_api_key else None,
            "embeddings": settings.embedding_model_id if settings.gemini_api_key else None}


# ---------------------------------------------------------------------------------------------------------------
class AskIn(BaseModel):
    question: str = Field(min_length=3, max_length=600)
    conversation_id: str | None = None


class AskOut(BaseModel):
    conversation_id: str
    answer: str
    mode: str
    citations: list[dict[str, Any]]
    tools: list[dict[str, Any]]
    note: str | None = None
    charts: list[dict[str, Any]] = []


@app.post("/v1/assistant/ask", response_model=AskOut)
def ask(body: AskIn, user: User = Depends(current_user), settings: Settings = Depends(get_settings)) -> AskOut:
    data = SqlData(user, get_vector_store())
    q = data.quota()
    if not q.get("allowed"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"This workspace has used its {q.get('limit')} assistant questions for the month. "
                            "A City Administrator can change the plan in Settings.")
    a = answer_question(body.question.strip(), data, get_chat_model(), get_embedder(),
                        settings.rag_top_k, settings.rag_min_similarity, settings.max_tool_rounds,
                        get_reranker(), settings.rag_candidates)
    shown = a.answer + (f" ({a.note})" if a.note else "")
    conv = data.save(body.conversation_id, body.question.strip(), shown, a.citations, a.chunk_ids, a.fact_count,
                     a.mode, a.tools, a.charts)
    return AskOut(conversation_id=conv, answer=shown, mode=a.mode, citations=a.citations, tools=a.tools, note=a.note,
                  charts=a.charts)


# ---------------------------------------------------------------------------------------------------------------
@app.post("/v1/documents/{document_id}/ingest")
def ingest_document(document_id: str, user: User = Depends(current_officer), token: str = Depends(bearer),
                    settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    try:
        r = ingest(user, token, document_id, settings, get_embedder())
    except IngestError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e)) from e
    return {"document_id": r.document_id, "pages": r.pages, "chunks": r.chunks, "embedded": r.embedded, "warning": r.warning}


@app.post("/v1/documents/reindex")
def reindex(user: User = Depends(current_officer)) -> dict[str, Any]:
    """Embeds every chunk of this municipality that has no vector yet (or one from an older model)."""
    embedder = get_embedder()
    if embedder is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "No embedding model is configured (set GEMINI_API_KEY).")
    try:
        return {"embedded": embed_missing(user, embedder)}
    except ProviderError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Embedding failed: {e}") from e


@app.get("/v1/documents/search")
def search(q: str, k: int = 8, user: User = Depends(current_user), settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Retrieval only, for inspecting what the assistant would see. Scoped by RLS like everything else."""
    embedder = get_embedder()
    try:
        emb = embedder.embed_query(q) if embedder else None
    except ProviderError:
        emb = None                       # keyword search still works
    store = get_vector_store()
    hits = SqlData(user, store).match_chunks(q, emb, min(max(k, 1), 12), settings.rag_min_similarity, None)
    return {"semantic": emb is not None, "vector_store": "qdrant" if store else "pgvector",
            "hits": [{k_: v for k_, v in h.items() if k_ != "content"} for h in hits]}


@app.post("/v1/vector/sync")
def vector_sync(user: User = Depends(current_officer)) -> dict[str, Any]:
    """Rebuilds this organization's points in the separate vector database from the vectors in Postgres (no
    embedding calls). Use after switching VECTOR_STORE to qdrant, or if the index and Postgres have drifted."""
    store = get_vector_store()
    if store is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "VECTOR_STORE is pgvector: vectors are searched inside Supabase, nothing to sync.")
    try:
        n = sync_vector_store(user, store)
        return {"synced": n, "in_index": store.count(user.org_id)}
    except VectorStoreError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e


@app.post("/v1/documents/{document_id}/forget")
def document_forget(document_id: str, user: User = Depends(current_officer)) -> dict[str, Any]:
    """Removes a deleted document's points from the vector database. (Even before this runs, its passages can no
    longer be returned: every hit is re-read through Postgres, where the document is gone.)"""
    store = get_vector_store()
    if store is None:
        return {"removed": False, "reason": "pgvector: rows were deleted with the document"}
    try:
        store.delete_document(user.org_id, document_id)
    except VectorStoreError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e)) from e
    return {"removed": True}


# ---------------------------------------------------------------------------------------------------------- complaints
@app.post("/v1/complaints/{complaint_id}/analyse")
def complaint_analyse(complaint_id: str, user: User = Depends(current_user), token: str = Depends(bearer),
                      settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Category by meaning, duplicates by meaning within 150 m, and a photo check, recorded as suggestions.
    Anyone who can see the complaint (its submitter, or staff) may run it; the web app calls it on submission."""
    if not user.org_id:  # a resident: work in the municipality their complaint was filed with
        with as_user(user) as conn:
            org = conn.execute(text("select organization_id::text from complaints where id = cast(:id as uuid)"),
                               {"id": complaint_id}).scalar()
        if not org:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Complaint not found.")
        user = in_organization(user, org)
    try:
        a = complaint_ai.analyse_complaint(user, token, complaint_id, settings, get_embedder(), get_vision())
    except LookupError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    except ProviderError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"The AI service failed: {e}") from e
    c = a.classification
    return {"complaint_id": a.complaint_id, "notes": a.notes, "duplicates": a.duplicates, "image": a.image,
            "category": {"id": c.category_id, "name": c.category, "similarity": c.similarity, "margin": c.margin,
                         "scores": c.scores} if c else None}


@app.post("/v1/complaints/embed-missing")
def complaint_embed_missing(user: User = Depends(current_officer)) -> dict[str, Any]:
    """Embeds complaints submitted before AI analysis was switched on, so they can be matched as duplicates."""
    embedder = get_embedder()
    if embedder is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "No embedding model is configured (set GEMINI_API_KEY).")
    return {"embedded": complaint_ai.embed_missing(user, embedder)}


# --------------------------------------------------------------------------------------- operations: water, waste, traffic
def _require_admin(user: User) -> None:
    if user.role != "city_admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a City Administrator can do this.")


def _require_feature(user: User, feature: str, what: str) -> None:
    with as_user(user) as conn:
        ok = conn.execute(text("select app.plan_feature(app.org_id(), :f)"), {"f": feature}).scalar()
    if not ok:
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED,
                            f"{what} is part of the Professional and Enterprise plans. A City Administrator can change "
                            "the plan in Settings (test mode, no payment).")


def _start(user: User, kind: str, background: BackgroundTasks) -> dict[str, Any]:
    try:
        job = runner.create_job(user.org_id, user.id, kind)
    except runner.JobBusy as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
    return {"job_id": job, "runs_on": runner.dispatch(job, user.org_id, user.id, kind, background)}


@app.post("/v1/ops/demo", status_code=202)
def ops_demo(background: BackgroundTasks, user: User = Depends(current_user)) -> dict[str, Any]:
    """Replaces this workspace's operations data with the labelled demonstration dataset, then trains every model.
    Takes about a minute; follow it in ops_status()."""
    _require_admin(user)
    return _start(user, "demo", background)


@app.post("/v1/ops/train", status_code=202)
def ops_train(background: BackgroundTasks, user: User = Depends(current_user)) -> dict[str, Any]:
    """Retrains the water, waste and traffic models on the latest readings and re-plans collection routes."""
    _require_admin(user)
    _require_feature(user, "predictions", "Retraining the predictive models")
    return _start(user, "train", background)


class SimulateIn(BaseModel):
    road_id: str
    action: str = Field(pattern="^(close|reduce_capacity|add_demand)$")
    capacity_factor: float = Field(0.5, ge=0.05, le=1.0)
    extra_trips: float = Field(1500, ge=0, le=20000)


@app.post("/v1/traffic/simulate")
def traffic_simulate(body: SimulateIn, user: User = Depends(current_officer)) -> dict[str, Any]:
    """What-if: re-assigns peak-hour traffic with one road closed, narrowed or loaded with extra trips. Simulated."""
    _require_feature(user, "predictions", "Traffic simulation")
    try:
        with as_user(user) as conn:
            return ops_jobs.simulate(conn, user.org_id, user.id, body.road_id, body.action, body.capacity_factor,
                                     body.extra_trips)
    except ValueError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e


# ---------------------------------------------------------------------------------------------------------------
# Live weather and air quality. Public city data, so no sign-in: cached, and limited to the city's area.
_http = httpx.Client(headers={"user-agent": "CivicOS-API"})


def _location(lat: float | None, lon: float | None) -> tuple[float, float]:
    if (lat is None) != (lon is None):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Give both lat and lon, or neither.")
    try:
        return env.snap(lat, lon)
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e)) from e


def _live(key: str, fetch: Any) -> dict[str, Any]:
    try:
        return env.cached(key, fetch)
    except env.EnvironmentError_ as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Live data is unavailable right now ({e}).") from e


@app.get("/v1/environment/weather")
def environment_weather(lat: float | None = None, lon: float | None = None,
                        settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Current weather and a 5-day forecast in 3-hour steps. Defaults to the city centre."""
    la, lo = _location(lat, lon)
    return _live(f"weather:{la}:{lo}", lambda: env.get_weather(_http, settings.openweather_api_key, la, lo))


@app.get("/v1/environment/aqi")
def environment_aqi(lat: float | None = None, lon: float | None = None,
                    settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Air quality: official Indian AQI at the nearest CPCB station, US AQI (WAQI), and pollutant concentrations."""
    la, lo = _location(lat, lon)
    return _live(f"aqi:{la}:{lo}", lambda: env.get_air_quality(_http, settings.openweather_api_key,
                                                               settings.waqi_token, la, lo,
                                                               settings.cpcb_aqi_url or None, settings.cpcb_aqi_key))


@app.get("/v1/environment/stations")
def environment_stations(settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Every monitoring station in the city with its current AQI, worst first (CPCB India AQI, else WAQI US AQI)."""
    return _live("stations", lambda: env.get_stations(_http, settings.waqi_token, settings.cpcb_aqi_url or None,
                                                      settings.cpcb_aqi_key))


@app.get("/v1/traffic/live")
def traffic_live_now(user: User = Depends(current_user), settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    """Live congestion on the main corridors and current incidents (TomTom), refreshed every 20 minutes."""
    try:
        return traffic_live.get_live(_http, settings.tomtom_api_key)
    except env.EnvironmentError_ as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Live traffic is unavailable right now ({e}).") from e


@app.get("/v1/traffic/tiles/{z}/{x}/{y}.png")
def traffic_tile(z: int, x: int, y: int, user: User = Depends(current_user),
                 settings: Settings = Depends(get_settings)) -> Response:
    """Traffic flow overlay tiles for the city's maps. Proxied so the TomTom key never reaches the browser."""
    if not traffic_live.tile_allowed(z, x, y):
        return Response(status_code=204)
    try:
        png = traffic_live.flow_tile(_http, settings.tomtom_api_key, z, x, y)
    except env.EnvironmentError_ as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e)) from e
    return Response(png, media_type="image/png", headers={"cache-control": "private, max-age=300"})


# ---------------------------------------------------------------------------------------------------------------
# Accounts: need the service-role key, so they run here rather than in the browser.
def _admin(settings: Settings = Depends(get_settings)) -> accounts.SupabaseAdmin:
    try:
        return accounts.SupabaseAdmin(settings.supabase_url, settings.supabase_service_role_key,
                                      settings.supabase_anon_key, _http)
    except accounts.AccountError as e:
        raise HTTPException(e.status, e.message) from e


def _account(fn: Any) -> Any:
    try:
        return fn()
    except accounts.AccountError as e:
        raise HTTPException(e.status, e.message) from e


class RegisterIn(BaseModel):
    org_name: str = Field(min_length=1, max_length=120)
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)
    city: str | None = None


class JoinIn(BaseModel):
    org: str | None = Field(default=None, max_length=120)   # no longer needed: residents pick it per complaint
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)


class MemberIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=128)
    role: str
    department: str | None = None


class InviteIn(BaseModel):
    email: str = Field(max_length=254)
    role: str
    department: str | None = None
    redirect_to: str = Field(pattern=r"^https?://", max_length=500)


@app.post("/v1/accounts/register", status_code=201)
def account_register(body: RegisterIn, sb: accounts.SupabaseAdmin = Depends(_admin)) -> dict[str, Any]:
    """Creates a municipality workspace and its City Administrator. The browser then signs in with the password."""
    uid = _account(lambda: accounts.register_organization(sb, body.org_name, body.full_name, body.email,
                                                          body.password, body.city))
    return {"user_id": uid}


@app.get("/v1/accounts/organizations")
def account_organizations(sb: accounts.SupabaseAdmin = Depends(_admin)) -> dict[str, Any]:
    return {"organizations": _account(lambda: accounts.list_organizations(sb))}


@app.post("/v1/accounts/join", status_code=201)
def account_join(body: JoinIn, sb: accounts.SupabaseAdmin = Depends(_admin)) -> dict[str, Any]:
    """Resident sign-up. No municipality: residents choose one on each complaint."""
    return {"user_id": _account(lambda: accounts.join_as_citizen(sb, body.org, body.full_name, body.email,
                                                                 body.password))}


@app.post("/v1/team/members", status_code=201)
def team_add(body: MemberIn, user: User = Depends(current_user),
             sb: accounts.SupabaseAdmin = Depends(_admin)) -> dict[str, Any]:
    """A City Administrator adds a staff account to their own organization (the database enforces the seat limit)."""
    _require_admin(user)
    return {"message": _account(lambda: accounts.add_team_member(sb, user.org_id, body.full_name, body.email,
                                                                 body.password, body.role, body.department))}


@app.post("/v1/team/invite")
def team_invite(body: InviteIn, user: User = Depends(current_user), token: str = Depends(bearer),
                sb: accounts.SupabaseAdmin = Depends(_admin)) -> dict[str, Any]:
    _require_admin(user)
    return _account(lambda: accounts.invite_member(sb, token, body.email, body.role, body.department,
                                                   body.redirect_to))


@app.get("/v1/indicators")
def public_indicators(metric: str | None = None, year: int | None = None, ward: str | None = None,
                      authorization: str | None = Header(default=None),
                      sb: accounts.SupabaseAdmin = Depends(_admin)) -> JSONResponse:
    """Public data API. Authorization: Bearer <API key from Settings>. Without `metric` it lists the metrics.
    Limited to 60 requests a minute per organization."""
    key = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else ""
    if not key:
        return JSONResponse({"error": "Send your API key as: Authorization: Bearer <key>"}, 401)
    try:
        code, body = accounts.indicators(sb, key, metric, year if year and year > 0 else None, ward)
    except accounts.AccountError:
        return JSONResponse({"error": "The request could not be processed"}, 500)
    return JSONResponse(body, code, headers={"retry-after": "60"} if code == 429 else None)


@app.get("/v1/me")
def me(user: User = Depends(current_user)) -> dict[str, Any]:
    with as_user(user) as conn:
        org = conn.execute(text("select name, plan_code from public.organizations where id = cast(:id as uuid)"),
                           {"id": user.org_id}).mappings().first()
    return {"id": user.id, "email": user.email, "role": user.role, "organization": dict(org) if org else None}
