"""Sentence Transformers embedding loader and batch encoder."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal
from sentence_transformers import SentenceTransformer

from .config import settings

PrefixMode = Literal["passage", "query", "none"]


@lru_cache(maxsize=2)
def get_model(model_name: str = settings.embedding_model) -> SentenceTransformer:
    """Load and cache the SentenceTransformer model."""
    return SentenceTransformer(model_name)


def apply_e5_prefix(texts: list[str], model_name: str, prefix_mode: PrefixMode) -> list[str]:
    """E5 models require 'passage: ' for documents and 'query: ' for queries."""
    if prefix_mode == "none" or "e5" not in model_name.lower():
        return texts
    prefix = f"{prefix_mode}: "
    return [t if t.startswith(prefix) else f"{prefix}{t}" for t in texts]


def encode_texts(
    texts: list[str],
    model_name: str | None = None,
    prefix_mode: PrefixMode = "passage",
) -> tuple[str, int, list[list[float]]]:
    """Encode a batch of texts into normalized float vectors."""
    resolved_model = (model_name or settings.embedding_model).strip()
    model = get_model(resolved_model)
    prepared = apply_e5_prefix(texts, resolved_model, prefix_mode)

    vectors = model.encode(
        prepared,
        batch_size=settings.default_batch_size,
        normalize_embeddings=settings.normalize_embeddings,
        convert_to_numpy=True,
        show_progress_bar=False,
    )

    as_lists = [vec.tolist() for vec in vectors]
    dim = len(as_lists[0]) if as_lists else settings.embedding_dim
    return resolved_model, dim, as_lists
