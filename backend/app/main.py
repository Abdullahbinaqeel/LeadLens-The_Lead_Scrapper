"""LeadLens API. Also serves the built web app, so everything runs on one local address."""
import logging
import secrets
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .api import auth, leads
from .api.deps import ApiError
from .config import PROJECT_DIR, get_settings
from .db import SessionLocal, engine
from .repositories.models import Base
from .workers.runner import Worker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("leadlens.api")
settings = get_settings()
DIST = PROJECT_DIR / "web" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    app.state.worker = None
    if settings.run_worker:
        app.state.worker = Worker(settings)
        app.state.worker.start()
    yield
    if app.state.worker:
        app.state.worker.stop()


app = FastAPI(title="LeadLens API", version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None,
              openapi_url="/api/v1/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=1000)

CSP = ("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
       "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")


@app.middleware("http")
async def guard(request: Request, call_next):
    # Changes are accepted only from our own pages: the header cannot be sent cross-site without CORS.
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        same = origin is None or urlsplit(origin).netloc == request.headers.get("host")
        if not same or request.headers.get("x-requested-with") != "LeadLens":
            return JSONResponse({"code": "BAD_ORIGIN", "message": "This request was not accepted."}, 403)
        if int(request.headers.get("content-length") or 0) > 100_000:
            return JSONResponse({"code": "TOO_LARGE", "message": "This request is too large."}, 413)
    response = await call_next(request)
    h = response.headers
    h["Content-Security-Policy"] = CSP
    h["X-Content-Type-Options"] = "nosniff"
    h["Referrer-Policy"] = "no-referrer"
    h["X-Frame-Options"] = "DENY"
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.path.startswith("/api/"):
        h["Cache-Control"] = "no-store"
    elif request.url.path.startswith("/assets/"):
        h["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        h["Cache-Control"] = "no-cache"
    return response


app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.host_list)


@app.exception_handler(ApiError)
async def on_api_error(_: Request, exc: ApiError):
    return JSONResponse({"code": exc.code, "message": exc.message}, exc.status)


@app.exception_handler(RequestValidationError)
async def on_validation(_: Request, exc: RequestValidationError):
    fields = {}
    for e in exc.errors():
        name = str(e["loc"][-1]) if e["loc"] else "form"
        fields.setdefault(name, e["msg"].removeprefix("Value error, "))
    return JSONResponse({"code": "VALIDATION", "message": "Check the highlighted fields.", "fields": fields}, 422)


@app.exception_handler(HTTPException)
async def on_http(_: Request, exc: HTTPException):
    return JSONResponse({"code": f"HTTP_{exc.status_code}", "message": "This address does not exist."
                         if exc.status_code == 404 else "The request could not be completed."}, exc.status_code)


@app.exception_handler(Exception)
async def on_error(_: Request, exc: Exception):
    ref = f"{secrets.token_hex(2)}-{secrets.token_hex(1)}".upper()
    log.error("unhandled error %s", ref, exc_info=exc)
    return JSONResponse({"code": "SERVER_ERROR", "reference": ref,
                         "message": f"Unable to complete the request. Try again. Reference: {ref}"}, 500)


api = APIRouter(prefix="/api/v1")


@api.get("/health")
def health(request: Request):
    worker = request.app.state.worker
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
        ok = worker is None or worker.healthy
    except Exception:
        ok = False
    return JSONResponse({"status": "ok" if ok else "degraded",
                         "ai": bool(settings.llm_api_key.get_secret_value()),
                         "pagespeed": bool(settings.pagespeed_api_key.get_secret_value())}, 200 if ok else 503)


api.include_router(auth.router)
api.include_router(leads.router)
app.include_router(api)

if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"))


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    if path.startswith("api/"):
        raise ApiError(404, "NOT_FOUND", "This address does not exist.")
    if path == "favicon.svg" and (DIST / path).is_file():
        return FileResponse(DIST / path)
    if not (DIST / "index.html").is_file():
        return JSONResponse({"message": "The web app is not built yet. Run npm run build in the web folder."}, 503)
    return FileResponse(DIST / "index.html")
