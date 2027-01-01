from contextlib import asynccontextmanager
import os
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import inspect, text

from app.api.router import api_router
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
import app.models  # noqa: F401 - register SQLAlchemy metadata
from app.seed import initialize_database_seed

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    inspector = inspect(engine)
    user_cols = {column["name"] for column in inspector.get_columns("users")}
    with engine.begin() as connection:
        if "parent_user_id" not in user_cols:
            connection.execute(text("ALTER TABLE users ADD COLUMN parent_user_id VARCHAR(36)"))
        if "failed_login_attempts" not in user_cols:
            connection.execute(text("ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0"))
        if "locked_until" not in user_cols:
            connection.execute(text("ALTER TABLE users ADD COLUMN locked_until DATETIME"))
        if "password_changed_at" not in user_cols:
            connection.execute(text("ALTER TABLE users ADD COLUMN password_changed_at DATETIME"))
            connection.execute(text("UPDATE users SET password_changed_at = CURRENT_TIMESTAMP WHERE password_changed_at IS NULL"))
        if "password_history_json" not in user_cols:
            connection.execute(text("ALTER TABLE users ADD COLUMN password_history_json JSON"))
    ff_cols = {column["name"] for column in inspector.get_columns("feedback_forms")}
    if "review_remarks" not in ff_cols:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE feedback_forms ADD COLUMN review_remarks TEXT"))
    fs_cols = {column["name"] for column in inspector.get_columns("feedback_submissions")}
    with engine.begin() as connection:
        if "approval_status" not in fs_cols:
            connection.execute(
                text("ALTER TABLE feedback_submissions ADD COLUMN approval_status VARCHAR(24) NOT NULL DEFAULT 'PENDING_APPROVAL'")
            )
        if "reviewed_by" not in fs_cols:
            connection.execute(text("ALTER TABLE feedback_submissions ADD COLUMN reviewed_by VARCHAR(36)"))
        if "reviewed_at" not in fs_cols:
            connection.execute(text("ALTER TABLE feedback_submissions ADD COLUMN reviewed_at DATETIME"))
        if "review_remarks" not in fs_cols:
            connection.execute(text("ALTER TABLE feedback_submissions ADD COLUMN review_remarks TEXT"))
    with SessionLocal() as db:
        initialize_database_seed(db)
    # Start private embedded AI engine (loopback-only, WebUI disabled, ephemeral 256-bit API key)
    ai_runtime = None
    if "PYTEST_CURRENT_TEST" not in os.environ:
        from app.services.ai_engine_service import gemma_runtime

        ai_runtime = gemma_runtime
        ai_runtime.start_private_engine()
        if settings.PREWARM_AI_ON_STARTUP:
            ai_runtime.warmup_async()
    try:
        yield
    finally:
        if ai_runtime is not None:
            ai_runtime.stop_private_engine()


_is_prod = settings.APP_ENV.strip().lower() == "production"

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description=(
        "Confidential Role-Based Equipment Feedback & Assessment Management System. "
        "Enforces strict multi-admin isolation, immutable versioned 7-section forms, "
        "and unit-level equipment tracking."
    ),
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
    expose_headers=["Content-Disposition"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


@app.get("/health", tags=["Health"])
def health_check():
    return {"status": "ok", "service": settings.APP_NAME}


app.include_router(api_router)


# Serve built React SPA when frontend/dist exists (enables single-port Cloudflare Tunnel & Cloud Docker deploy)
_DEFAULT_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
_FRONTEND_DIST = Path(os.environ.get("FRONTEND_DIST_DIR", str(_DEFAULT_DIST))).resolve()

if (_FRONTEND_DIST / "index.html").is_file():

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="API route not found.")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and str(candidate).startswith(str(_FRONTEND_DIST))
        ):
            return FileResponse(candidate)
        return FileResponse(_FRONTEND_DIST / "index.html")
