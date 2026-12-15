import pytest

from app.services.error_reporting import report_error


@pytest.mark.asyncio
async def test_error_details_redact_credentials_before_logging(caplog):
    await report_error(
        "database:connection",
        "Database gagal diakses.",
        RuntimeError("MQTT_PASSWORD=private AUTH_TOKEN=abc123"),
    )

    assert "private" not in caplog.text
    assert "abc123" not in caplog.text
    assert "[REDACTED]" in caplog.text
