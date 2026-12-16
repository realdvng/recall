# Recall — Personal WhatsApp Knowledge & Search Pipeline

Data ingestion and retrieval pipeline for exported WhatsApp conversations (`.txt`), backed by PostgreSQL + `pgvector` and a Python Sentence Transformers ML service.

## Milestones Implemented
- **M1**: Project setup, Docker Compose (`pgvector/pgvector:pg16`), and PostgreSQL schema (`users`, `chats`, `messages`, `message_embeddings`).
- **M2**: Robust WhatsApp `.txt` export parser (multi-line messages, Android/iOS date formats, system messages, deleted messages, media placeholders, colons in text, URL extraction).
- **M3**: Import & persist conversations into PostgreSQL (`POST /api/imports/whatsapp`).
- **M4**: Keyword + URL + sender + date full-text search with nearby context messages (`GET /api/search`).
- **M5**: Python FastAPI ML service (`intfloat/multilingual-e5-small`, 384-dim) + batched Express embedding generation pipeline (`GET /api/embeddings/status`, `POST /api/embeddings/generate`).

## Quick Start

1. Start PostgreSQL + pgvector (port `5435`):
   ```bash
   docker compose up -d
   ```
2. Start the Python ML service (port `8020`):
   ```bash
   cd ml-service
   .venv/bin/uvicorn app.main:app --port 8020
   ```
3. Start the Express API server (port `4010`):
   ```bash
   cd server
   npm run dev
   ```
4. Start the React client (port `5176`):
   ```bash
   cd client
   npm run dev
   ```
