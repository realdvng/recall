import { Router } from 'express';
import { env } from '../../config/env.js';
import { checkMlServiceHealth, generatePendingEmbeddings, getEmbeddingStats, } from './embeddings.service.js';
export const embeddingsRouter = Router();
embeddingsRouter.get('/status', async (req, res) => {
    const modelName = String(req.query.modelName || env.embeddingModel);
    const chatId = req.query.chatId ? Number(req.query.chatId) : null;
    try {
        const [mlHealth, stats] = await Promise.all([
            checkMlServiceHealth(),
            getEmbeddingStats(modelName, chatId),
        ]);
        res.json({
            mlService: mlHealth,
            ...stats,
        });
    }
    catch (err) {
        console.error('Embedding status failed:', err);
        res.status(500).json({ error: 'Failed to inspect embedding status.' });
    }
});
embeddingsRouter.post('/generate', async (req, res) => {
    const chatId = req.body?.chatId ? Number(req.body.chatId) : null;
    const modelName = req.body?.modelName ? String(req.body.modelName) : env.embeddingModel;
    const batchSize = req.body?.batchSize ? Number(req.body.batchSize) : 32;
    const force = Boolean(req.body?.force);
    try {
        const result = await generatePendingEmbeddings({
            chatId,
            modelName,
            batchSize,
            force,
        });
        if (result.status === 'skipped_ml_offline') {
            res.status(503).json(result);
            return;
        }
        res.json(result);
    }
    catch (err) {
        console.error('Embedding generation failed:', err);
        res.status(500).json({ error: 'Failed to generate embeddings.' });
    }
});
