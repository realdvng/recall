import dotenv from 'dotenv';
dotenv.config();
export const env = {
    port: Number(process.env.PORT || 4010),
    databaseUrl: process.env.DATABASE_URL ||
        'postgresql://recall:recall_dev_password@localhost:5435/recall',
    mlServiceUrl: process.env.ML_SERVICE_URL || 'http://127.0.0.1:8020',
    embeddingModel: process.env.EMBEDDING_MODEL || 'intfloat/multilingual-e5-small',
    llmProvider: process.env.LLM_PROVIDER || 'auto', // auto | gemini | openai | ollama | extractive
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    llmModel: process.env.LLM_MODEL || '',
    whatsappConnectorUrl: process.env.WHATSAPP_CONNECTOR_URL || 'http://127.0.0.1:4020',
    connectorInternalSecret: process.env.CONNECTOR_INTERNAL_SECRET || 'recall-local-connector-secret',
};
