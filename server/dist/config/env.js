import dotenv from 'dotenv';
dotenv.config();
export const env = {
    port: Number(process.env.PORT || 4010),
    databaseUrl: process.env.DATABASE_URL ||
        'postgresql://recall:recall_dev_password@localhost:5435/recall',
    mlServiceUrl: process.env.ML_SERVICE_URL || 'http://127.0.0.1:8020',
    embeddingModel: process.env.EMBEDDING_MODEL || 'intfloat/multilingual-e5-small',
};
