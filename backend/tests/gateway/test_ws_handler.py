"""Tests for DesktopChannel WebSocket handling (via FastAPI TestClient)."""

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect


def test_ws_connect_no_auth(client: TestClient):
    """Connecting without proper auth should close with 4001."""
    with pytest.raises(WebSocketDisconnect) as exc, client.websocket_connect(
        "/ws/chat/test-sess"
    ):
        pass
    assert exc.value.code == 4001


@pytest.mark.skip(
    reason="TestClient + SessionManager worker (asyncio.create_task) hangs: "
    "worker's queue.get() never returns in TestClient's event loop context. "
    "Manual WS or integration test recommended."
)
def test_ws_echo_flow(client: TestClient, mock_settings):
    """Test full echo flow via TestClient with valid token."""
    headers = {"Authorization": f"Bearer {mock_settings.auth_token}"}

    with client.websocket_connect(
        "/ws/chat/test-sess", headers=headers
    ) as websocket:
        websocket.send_json(
            {"type": "chat.send", "payload": {"content": "Hello Request"}}
        )

        data = websocket.receive_json()
        assert data["type"] == "agent.message"
        assert "[echo] Hello Request" in data["payload"]["content"]
