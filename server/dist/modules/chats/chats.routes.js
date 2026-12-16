import { Router } from 'express';
import { pool } from '../../db/pool.js';
export const chatsRouter = Router();
chatsRouter.get('/', async (_req, res) => {
    try {
        const result = await pool.query(`SELECT
         c.id,
         c.chat_name,
         c.chat_type,
         c.source_filename,
         c.message_count,
         c.imported_at,
         COUNT(DISTINCT m.sender) FILTER (WHERE m.sender IS NOT NULL)::int AS participant_count,
         COALESCE(SUM(cardinality(m.urls)), 0)::int AS link_count
       FROM chats c
       LEFT JOIN messages m ON m.chat_id = c.id
       GROUP BY c.id
       ORDER BY c.imported_at DESC`);
        res.json({ chats: result.rows });
    }
    catch (err) {
        console.error('List chats failed:', err);
        res.status(500).json({ error: 'Failed to load chats.' });
    }
});
chatsRouter.delete('/:chatId', async (req, res) => {
    const chatId = Number(req.params.chatId);
    if (!Number.isFinite(chatId)) {
        res.status(400).json({ error: 'Invalid chatId' });
        return;
    }
    try {
        const result = await pool.query('DELETE FROM chats WHERE id = $1 RETURNING id', [chatId]);
        if (result.rowCount === 0) {
            res.status(404).json({ error: 'Chat not found' });
            return;
        }
        res.json({ deletedId: chatId });
    }
    catch (err) {
        console.error('Delete chat failed:', err);
        res.status(500).json({ error: 'Failed to delete chat.' });
    }
});
