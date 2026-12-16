"""Configuration for the Recall ML embedding service."""

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    embedding_model: str = "intfloat/multilingual-e5-small"
    embedding_dim: int = 384
    port: int = 8020
    default_batch_size: int = 32
    normalize_embeddings: bool = True

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
