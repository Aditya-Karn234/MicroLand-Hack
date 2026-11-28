import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.database import init_db
from app.routers import ai, auth, demo, doses, medications, safety
from app.services.safety_engine import get_engine
from app.timeutil import now_local

log = logging.getLogger("aayumitra")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    get_engine()  # fail fast if drug_safety.json is broken
    yield


app = FastAPI(
    title="AayuMitra API",
    version="0.1.0",
    description="Medicine companion for elderly patients. Deterministic safety engine + bounded AI helper.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def calm_500(_: Request, exc: Exception):
    """Never show a stack trace to a senior."""
    log.exception("Unhandled error", exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={
            "detail": {
                "code": "server_error",
                "message": "Something went wrong on our side. Your saved schedule is safe. Please try again.",
            }
        },
    )


@app.get("/health", tags=["health"])
def health():
    return {
        "status": "ok",
        "time": now_local().isoformat(),
        "safety_rules_version": get_engine().data.get("version"),
        "ai_configured": bool(get_settings().gemini_api_key),
    }


for r in (auth.router, medications.router, doses.router, safety.router, ai.router, demo.router):
    app.include_router(r)
