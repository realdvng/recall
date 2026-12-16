import { Router } from 'express';
import { searchMessages } from './search.service.js';
export const searchRouter = Router();
searchRouter.get('/', async (req, res) => {
    const queryText = String(req.query.q || '').trim();
    const chatId = req.query.chatId ? Number(req.query.chatId) : null;
    const sender = req.query.sender ? String(req.query.sender).trim() : null;
    const hasLinks = req.query.hasLinks === 'true';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 15)));
    const contextWindow = Math.min(5, Math.max(0, Number(req.query.contextWindow ?? 2)));
    const rawMode = String(req.query.mode || 'hybrid').toLowerCase();
    const mode = rawMode === 'semantic' || rawMode === 'keyword' || rawMode === 'hybrid'
        ? rawMode
        : 'hybrid';
    if (!queryText && !hasLinks && !sender) {
        res.status(400).json({ error: 'Provide a search query (q), sender, or hasLinks=true.' });
        return;
    }
    try {
        const response = await searchMessages({
            q: queryText,
            chatId,
            sender,
            hasLinks,
            limit,
            contextWindow,
            mode,
        });
        res.json(response);
    }
    catch (err) {
        console.error('Search failed:', err);
        const msg = err instanceof Error ? err.message : 'Search query failed.';
        const status = mode === 'semantic' && /ML service|fetch failed|ECONNREFUSED/i.test(msg) ? 503 : 500;
        res.status(status).json({ error: msg });
    }
});
