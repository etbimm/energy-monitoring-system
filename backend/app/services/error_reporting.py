from __future__ import annotations

import logging
import re

log = logging.getLogger("ems.errors")
_SENSITIVE_VALUE = re.compile(
    r"(?i)\b([\w-]*(?:password|passwd|token|secret|authorization|api[_-]?key))\b\s*[:=]\s*([^\s,;]+)"
)
_URL_CREDENTIALS = re.compile(r"(://)[^/@\s]+:[^/@\s]+@")
_BEARER_TOKEN = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/-]+=*")


def _safe_text(value: str, limit: int = 500) -> str:
    value = _URL_CREDENTIALS.sub(r"\1[REDACTED]@", value)
    value = _BEARER_TOKEN.sub("Bearer [REDACTED]", value)
    value = _SENSITIVE_VALUE.sub(r"\1=[REDACTED]", value)
    return value[:limit]


async def report_error(
    key: str,
    summary: str,
    error: Exception | str | None = None,
) -> None:
    safe_summary = _safe_text(summary)
    detail = ""
    if error is not None:
        detail = _safe_text(
            f"{type(error).__name__}: {error}" if isinstance(error, Exception) else error,
            800,
        )
    log.error(
        "Error baru [%s]: %s%s",
        _safe_text(key, 120),
        safe_summary,
        f" ({detail})" if detail else "",
    )
