"""Tests for Recall ML embedding service."""

from fastapi.testclient import TestClient

from app.main import app


def test_health_and_384d_embeddings():
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        hdata = health.json()
        assert hdata["model_name"] == "intfloat/multilingual-e5-small"
        assert hdata["dimensions"] == 384

        resp = client.post(
            "/embed",
            json={
                "texts": [
                    "Here is a Docker tutorial for beginners.",
                    "यह डॉकर सीखने के लिए एक गाइड है।",
                ],
                "prefix_mode": "passage",
            },
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["count"] == 2
        assert data["dimensions"] == 384
        assert len(data["embeddings"][0]) == 384
        assert len(data["embeddings"][1]) == 384
