CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chats (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_name TEXT NOT NULL,
  chat_type TEXT NOT NULL DEFAULT 'whatsapp',
  source_filename TEXT,
  message_count INTEGER NOT NULL DEFAULT 0,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  chat_id BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  seq_index INTEGER NOT NULL,
  sender TEXT,
  message_text TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text',
  original_message_id TEXT,
  urls TEXT[] NOT NULL DEFAULT '{}',
  search_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('english', COALESCE(sender, '') || ' ' || message_text)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_seq
  ON messages (chat_id, seq_index);

CREATE INDEX IF NOT EXISTS idx_messages_timestamp
  ON messages (timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_messages_search_vector
  ON messages USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_messages_urls
  ON messages USING GIN (urls);

CREATE TABLE IF NOT EXISTS message_embeddings (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  model_name VARCHAR(100) NOT NULL DEFAULT 'intfloat/multilingual-e5-small',
  embedding VECTOR(384) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, model_name)
);

-- Migrate earlier M1 unique constraint (message_id) -> (message_id, model_name) if present
ALTER TABLE message_embeddings
  DROP CONSTRAINT IF EXISTS message_embeddings_message_id_key;

ALTER TABLE message_embeddings
  ALTER COLUMN model_name SET DEFAULT 'intfloat/multilingual-e5-small';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'message_embeddings_message_id_model_name_key'
  ) THEN
    ALTER TABLE message_embeddings
      ADD CONSTRAINT message_embeddings_message_id_model_name_key
      UNIQUE (message_id, model_name);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_message_embeddings_model
  ON message_embeddings (model_name);

CREATE INDEX IF NOT EXISTS idx_message_embeddings_cosine
  ON message_embeddings USING hnsw (embedding vector_cosine_ops);

-- Seed a default local user for M1-M5 single-user testing
INSERT INTO users (id, name, email)
VALUES (1, 'Local User', 'local@recall.dev')
ON CONFLICT (id) DO NOTHING;
