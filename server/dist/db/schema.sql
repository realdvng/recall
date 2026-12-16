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
  source TEXT NOT NULL DEFAULT 'whatsapp_export',
  external_chat_id TEXT,
  sync_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_synced_at TIMESTAMPTZ,
  source_filename TEXT,
  message_count INTEGER NOT NULL DEFAULT 0,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE chats ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'whatsapp_export';
ALTER TABLE chats ADD COLUMN IF NOT EXISTS external_chat_id TEXT;
ALTER TABLE chats ADD COLUMN IF NOT EXISTS sync_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chats ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_source_external_id
  ON chats (source, external_chat_id)
  WHERE external_chat_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  chat_id BIGINT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  seq_index INTEGER NOT NULL,
  sender TEXT,
  message_text TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text',
  source TEXT NOT NULL DEFAULT 'whatsapp_export',
  external_message_id TEXT,
  original_message_id TEXT,
  urls TEXT[] NOT NULL DEFAULT '{}',
  search_vector TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('english', COALESCE(sender, '') || ' ' || message_text)
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'whatsapp_export';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS external_message_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_chat_external_id
  ON messages (chat_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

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

-- Seed a default local user for M1-M7 single-user testing
INSERT INTO users (id, name, email)
VALUES (1, 'Local User', 'local@recall.dev')
ON CONFLICT (id) DO NOTHING;

-- M7: Q&A conversation sessions and messages
CREATE TABLE IF NOT EXISTS qa_sessions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE DEFAULT 1,
  chat_id BIGINT REFERENCES chats(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qa_messages (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES qa_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qa_messages_session
  ON qa_messages (session_id, created_at ASC);

-- M12: Direct WhatsApp Web connection & sync monitoring
CREATE TABLE IF NOT EXISTS whatsapp_connections (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE DEFAULT 1,
  provider TEXT NOT NULL DEFAULT 'whatsapp_web',
  status TEXT NOT NULL DEFAULT 'disconnected',
  account_name TEXT,
  phone_number TEXT,
  self_bot_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  command_prefix TEXT NOT NULL DEFAULT '/recall',
  self_chat_id TEXT,
  include_sources_in_reply BOOLEAN NOT NULL DEFAULT FALSE,
  self_qa_session_id BIGINT REFERENCES qa_sessions(id) ON DELETE SET NULL,
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

ALTER TABLE whatsapp_connections ADD COLUMN IF NOT EXISTS self_bot_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE whatsapp_connections ADD COLUMN IF NOT EXISTS command_prefix TEXT NOT NULL DEFAULT '/recall';
ALTER TABLE whatsapp_connections ADD COLUMN IF NOT EXISTS self_chat_id TEXT;
ALTER TABLE whatsapp_connections ADD COLUMN IF NOT EXISTS include_sources_in_reply BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE whatsapp_connections ADD COLUMN IF NOT EXISTS self_qa_session_id BIGINT REFERENCES qa_sessions(id) ON DELETE SET NULL;

INSERT INTO whatsapp_connections (user_id, provider, status)
VALUES (1, 'whatsapp_web', 'disconnected')
ON CONFLICT (user_id, provider) DO NOTHING;
