import { Router } from 'express';
import { pool } from '../../db/pool.js';
export const messagesRouter = Router();
messagesRouter.get('/chat/:chatId', async (req, res) => {
    const chatId = Number(req.params.chatId);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    if (!Number.isFinite(chatId)) {
        res.status(400).json({ error: 'Invalid chatId' });
        return;
    }
    try {
        const result = await pool.query(`SELECT id, chat_id, seq_index, sender, message_text, timestamp, message_type, urls
       FROM messages
       WHERE chat_id = $1
       ORDER BY seq_index ASC
       LIMIT $2 OFFSET $3`, [chatId, limit, offset]);
        res.json({ messages: result.rows });
    }
    catch (err) {
        console.error('Fetch messages failed:', err);
        res.status(500).json({ error: 'Failed to fetch messages.' });
    }
});
