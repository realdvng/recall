import cors from 'cors';
import express from 'express';
import { aiRouter } from './modules/ai/ai.routes.js';
import { chatsRouter } from './modules/chats/chats.routes.js';
import { connectionsRouter, internalWhatsAppRouter, } from './modules/connections/connections.routes.js';
import { embeddingsRouter } from './modules/embeddings/embeddings.routes.js';
import { importsRouter } from './modules/imports/imports.routes.js';
import { messagesRouter } from './modules/messages/messages.routes.js';
import { searchRouter } from './modules/search/search.routes.js';
export function createApp() {
    const app = express();
    app.use(cors());
    app.use(express.json({ limit: '15mb' }));
    app.get('/api/health', (_req, res) => {
        res.json({ status: 'ok', service: 'recall-server' });
    });
    app.use('/api/imports', importsRouter);
    app.use('/api/chats', chatsRouter);
    app.use('/api/messages', messagesRouter);
    app.use('/api/search', searchRouter);
    app.use('/api/embeddings', embeddingsRouter);
    app.use('/api/connections', connectionsRouter);
    app.use('/api/internal/whatsapp', internalWhatsAppRouter);
    app.use('/api', aiRouter);
    return app;
}
