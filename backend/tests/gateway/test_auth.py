from unittest.mock import MagicMock

import pytest

from src.exceptions import AuthenticationError
from src.gateway.auth import authenticate_ws


@pytest.mark.asyncio
async def test_auth_localhost(mock_ws, mock_settings):
    """Localhost connections should be trusted without token."""
    mock_ws.client.host = "127.0.0.1"
    identity = await authenticate_ws(mock_ws, mock_settings)
    assert identity == "local:*"

    mock_ws.client.host = "::1"
    identity = await authenticate_ws(mock_ws, mock_settings)
    assert identity == "local:*"

@pytest.mark.asyncio
async def test_auth_remote_valid_token(mock_ws, mock_settings):
    """Remote connection with valid token."""
    mock_ws.client.host = "10.0.0.1"
    mock_ws.headers = {"authorization": f"Bearer {mock_settings.auth_token}"}

    identity = await authenticate_ws(mock_ws, mock_settings)
    assert identity.startswith("token:")

@pytest.mark.asyncio
async def test_auth_remote_invalid_token(mock_ws, mock_settings):
    """Remote connection with invalid token should fail."""
    mock_ws.client.host = "10.0.0.1"
    mock_ws.headers = {"authorization": "Bearer bad-token"}

    with pytest.raises(AuthenticationError):
        await authenticate_ws(mock_ws, mock_settings)

@pytest.mark.asyncio
async def test_auth_remote_missing_header(mock_ws, mock_settings):
    """Remote connection without auth header should fail."""
    mock_ws.client.host = "10.0.0.1"
    mock_ws.headers = {}

    with pytest.raises(AuthenticationError):
        await authenticate_ws(mock_ws, mock_settings)

@pytest.mark.asyncio
async def test_auth_no_token_configured(mock_ws):
    """If no auth_token is configured, remote connections should fail safely."""
    settings = MagicMock()
    settings.auth_token = ""
    mock_ws.client.host = "10.0.0.1"

    with pytest.raises(AuthenticationError, match="No auth_token configured"):
        await authenticate_ws(mock_ws, settings)
