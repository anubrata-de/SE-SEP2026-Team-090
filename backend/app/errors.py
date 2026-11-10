"""API errors in the shape the frontend expects: {"code", "message", "fields"?}.

Codes mirror frontend/src/api/errors.ts. Google sign-in adds GOOGLE_AUTH_FAILED,
GOOGLE_UNAVAILABLE, EMAIL_NOT_ALLOWED and SIGNUP_EXPIRED.
"""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, fields: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.fields = fields


def unauthenticated(message: str = "Please log in to continue.") -> ApiError:
    return ApiError(401, "UNAUTHENTICATED", message)


def forbidden(message: str = "You don't have permission to do that.") -> ApiError:
    return ApiError(403, "FORBIDDEN", message)


def not_found(what: str = "That record") -> ApiError:
    return ApiError(404, "NOT_FOUND", f"{what} wasn't found.")


def conflict(code: str, message: str) -> ApiError:
    return ApiError(409, code, message)


def _body(code: str, message: str, fields: dict[str, str] | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {"code": code, "message": message}
    if fields:
        body["fields"] = fields
    return body


async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(_body(exc.code, exc.message, exc.fields), status_code=exc.status)


async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    fields: dict[str, str] = {}
    for error in exc.errors():
        key = ".".join(str(part) for part in error["loc"] if part not in ("body", "query", "path")) or "body"
        fields.setdefault(key, str(error["msg"]).removeprefix("Value error, "))
    message = next(iter(fields.values()), "Check the highlighted fields.")
    # 400, not FastAPI's default 422, to match the mock API.
    return JSONResponse(_body("VALIDATION", message, fields), status_code=400)


_HTTP_CODES = {401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND"}


async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    code = _HTTP_CODES.get(exc.status_code, "VALIDATION")
    return JSONResponse(_body(code, str(exc.detail)), status_code=exc.status_code, headers=exc.headers)


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _api_error)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, _validation_error)  # type: ignore[arg-type]
    app.add_exception_handler(StarletteHTTPException, _http_error)  # type: ignore[arg-type]
