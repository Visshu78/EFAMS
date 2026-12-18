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
    if "parent_user_id" not in {column["name"] for column in inspect(engine).get_columns("users")}:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN parent_user_id VARCHAR(36)"))
    with SessionLocal() as db:
        initialize_database_seed(db)
    # Pre-warm local GPU model in background so first OCR/Summary upload starts immediately (skipped in pytest/CPU)
    if settings.PREWARM_AI_ON_STARTUP and "PYTEST_CURRENT_TEST" not in os.environ:
        from app.services.ai_engine_service import gemma_runtime

        gemma_runtime.warmup_async()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description=(
        "Confidential Role-Based Equipment Feedback & Assessment Management System. "
        "Enforces strict multi-admin isolation, immutable versioned 7-section forms, "
        "and unit-level equipment tracking."
    ),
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
