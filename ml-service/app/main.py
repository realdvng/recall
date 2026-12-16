"""FastAPI entrypoint for Recall ML embedding generation service."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Literal
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .config import settings
from .embeddings import encode_texts, get_model


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Preload multilingual-e5-small on startup so first request is fast
    get_model(settings.embedding_model)
    yield


app = FastAPI(
    title="Recall ML Service",
    version="1.0.0",
    lifespan=lifespan,
)


class EmbedRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=256)
    model_name: str | None = None
    prefix_mode: Literal["passage", "query", "none"] = "passage"


class EmbedResponse(BaseModel):
    model_name: str
    dimensions: int
    count: int
    embeddings: list[list[float]]


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": "recall-ml-service",
        "model_name": settings.embedding_model,
        "dimensions": settings.embedding_dim,
    }


@app.post("/embed", response_model=EmbedResponse)
def generate_embeddings(req: EmbedRequest) -> EmbedResponse:
    cleaned = [t.strip() for t in req.texts]
    if any(not t for t in cleaned):
        raise HTTPException(status_code=400, detail="Texts must not contain empty strings.")

    model_name, dim, embeddings = encode_texts(
        cleaned,
        model_name=req.model_name,
        prefix_mode=req.prefix_mode,
    )
    return EmbedResponse(
        model_name=model_name,
        dimensions=dim,
        count=len(embeddings),
        embeddings=embeddings,
    )
