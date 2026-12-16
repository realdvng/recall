import { Router } from 'express';
import { pool } from '../../db/pool.js';
export const searchRouter = Router();
searchRouter.get('/', async (req, res) => {
    const queryText = String(req.query.q || '').trim();
    const chatId = req.query.chatId ? Number(req.query.chatId) : null;
    const sender = req.query.sender ? String(req.query.sender).trim() : null;
    const hasLinks = req.query.hasLinks === 'true';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 15)));
    const contextWindow = Math.min(5, Math.max(0, Number(req.query.contextWindow ?? 2)));
    if (!queryText && !hasLinks && !sender) {
        res.status(400).json({ error: 'Provide a search query (q), sender, or hasLinks=true.' });
        return;
    }
    try {
        const params = [];
        const conditions = ["m.message_type <> 'system'"];
        let rankExpr = '1.0';
        if (queryText) {
            params.push(queryText);
            const qIdx = params.length;
            params.push(`%${queryText}%`);
            const likeIdx = params.length;
            conditions.push(`(m.search_vector @@ websearch_to_tsquery('english', $${qIdx}) OR m.message_text ILIKE $${likeIdx} OR COALESCE(m.sender, '') ILIKE $${likeIdx})`);
            rankExpr = `ts_rank(m.search_vector, websearch_to_tsquery('english', $${qIdx})) + CASE WHEN m.message_text ILIKE $${likeIdx} THEN 0.25 ELSE 0 END`;
        }
        if (chatId && Number.isFinite(chatId)) {
            params.push(chatId);
            conditions.push(`m.chat_id = $${params.length}`);
        }
        if (sender) {
            params.push(`%${sender}%`);
            conditions.push(`m.sender ILIKE $${params.length}`);
        }
        if (hasLinks) {
            conditions.push('cardinality(m.urls) > 0');
        }
        params.push(limit);
        const limitIdx = params.length;
        const sql = `
      SELECT
        m.id,
        m.chat_id,
        c.chat_name,
        m.seq_index,
        m.sender,
        m.message_text,
        m.timestamp,
        m.message_type,
        m.urls,
        (${rankExpr})::float AS rank
      FROM messages m
      JOIN chats c ON c.id = m.chat_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY rank DESC, m.timestamp DESC
      LIMIT $${limitIdx}
    `;
        const matched = await pool.query(sql, params);
        const hits = matched.rows;
        if (hits.length === 0 || contextWindow === 0) {
            res.json({
                query: queryText,
                total: hits.length,
                results: hits.map((h) => ({ ...h, contextBefore: [], contextAfter: [] })),
            });
            return;
        }
        // Fetch nearby context messages for each hit
        const results = await Promise.all(hits.map(async (hit) => {
            const ctxRes = await pool.query(`SELECT id, seq_index, sender, message_text, timestamp, message_type, urls
           FROM messages
           WHERE chat_id = $1
             AND seq_index BETWEEN $2 AND $3
             AND seq_index <> $4
           ORDER BY seq_index ASC`, [
                hit.chat_id,
                hit.seq_index - contextWindow,
                hit.seq_index + contextWindow,
                hit.seq_index,
            ]);
            const contextBefore = ctxRes.rows.filter((r) => r.seq_index < hit.seq_index);
            const contextAfter = ctxRes.rows.filter((r) => r.seq_index > hit.seq_index);
            return {
                ...hit,
                contextBefore,
                contextAfter,
            };
        }));
        res.json({
            query: queryText,
            total: results.length,
            results,
        });
    }
    catch (err) {
        console.error('Search failed:', err);
        res.status(500).json({ error: 'Search query failed.' });
    }
});
