import uuid
from contextvars import ContextVar

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, field_errors: dict | None = None):
        self.status, self.code, self.message, self.field_errors = status, code, message, field_errors or {}


def not_found(what: str = "Resource") -> ApiError:
    return ApiError(404, "not_found", f"{what} not found")


def forbidden(msg: str = "Your role does not permit this action") -> ApiError:
    return ApiError(403, "forbidden", msg)


def conflict(msg: str) -> ApiError:
    return ApiError(409, "conflict", msg)


def invalid(msg: str, field_errors: dict | None = None) -> ApiError:
    return ApiError(422, "validation_error", msg, field_errors)


def body(code: str, message: str, field_errors: dict | None = None) -> dict:
    return {"code": code, "message": message, "request_id": request_id_var.get(), "field_errors": field_errors or {}}


async def request_id_middleware(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
    if not rid.isalnum() or len(rid) > 64:
        rid = uuid.uuid4().hex[:16]
    request_id_var.set(rid)
    response = await call_next(request)
    response.headers["X-Request-ID"] = rid
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers.setdefault("Cache-Control", "no-store")
    return response


def install(app):
    @app.exception_handler(ApiError)
    async def _api(_: Request, exc: ApiError):
        return JSONResponse(body(exc.code, exc.message, exc.field_errors), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _val(_: Request, exc: RequestValidationError):
        fe: dict[str, str] = {}
        for e in exc.errors():
            loc = ".".join(str(p) for p in e["loc"] if p not in ("body", "query", "path"))
            fe[loc or "_"] = e["msg"]
        return JSONResponse(body("validation_error", "Request validation failed", fe), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        codes = {401: "unauthenticated", 403: "forbidden", 404: "not_found", 405: "method_not_allowed", 429: "rate_limited"}
        return JSONResponse(body(codes.get(exc.status_code, "error"), str(exc.detail)), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception):
        import logging

        logging.getLogger("eventra").exception("unhandled error")
        return JSONResponse(body("internal_error", "An unexpected error occurred"), status_code=500)
