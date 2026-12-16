import { Router } from 'express';
import multer from 'multer';
import { pool } from '../../db/pool.js';
import { generatePendingEmbeddings } from '../embeddings/embeddings.service.js';
import { parseWhatsAppChat } from './whatsappParser.js';
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
});
export const importsRouter = Router();
importsRouter.post('/preview', upload.single('file'), (req, res) => {
    const rawContent = req.file
        ? req.file.buffer.toString('utf-8')
        : String(req.body?.content || '');
    if (!rawContent.trim()) {
        res.status(400).json({ error: 'No chat text or .txt file provided.' });
        return;
    }
    const dateOrder = (req.body?.dateOrder || 'auto');
    const parsed = parseWhatsAppChat(rawContent, { dateOrder });
    res.json({
        total: parsed.length,
        sample: parsed.slice(0, 20),
    });
});
importsRouter.post('/whatsapp', upload.single('file'), async (req, res) => {
    const rawContent = req.file
        ? req.file.buffer.toString('utf-8')
        : String(req.body?.content || '');
    if (!rawContent.trim()) {
        res.status(400).json({ error: 'Uploaded file or content is empty.' });
        return;
    }
    const defaultName = req.file?.originalname
        ? req.file.originalname.replace(/\.txt$/i, '').replace(/^WhatsApp Chat with /i, '')
        : 'Imported WhatsApp Chat';
    const chatName = String(req.body?.chatName || '').trim() || defaultName;
    const dateOrder = (req.body?.dateOrder || 'auto');
    const parsed = parseWhatsAppChat(rawContent, { dateOrder });
    if (parsed.length === 0) {
        res.status(400).json({
            error: 'Could not parse any WhatsApp messages. Verify the file follows WhatsApp .txt export formatting.',
        });
        return;
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const chatResult = await client.query(`INSERT INTO chats (user_id, chat_name, chat_type, source_filename, message_count)
       VALUES ($1, $2, 'whatsapp', $3, $4)
       RETURNING id, user_id, chat_name, chat_type, source_filename, message_count, imported_at`, [1, chatName, req.file?.originalname || null, parsed.length]);
        const chat = chatResult.rows[0];
        // Batch insert messages in chunks of 500
        const chunkSize = 500;
        for (let i = 0; i < parsed.length; i += chunkSize) {
            const chunk = parsed.slice(i, i + chunkSize);
            const values = [];
            const placeholders = [];
            chunk.forEach((msg, idx) => {
                const base = idx * 7;
                placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7})`);
                values.push(chat.id, msg.seqIndex, msg.sender, msg.message, msg.timestamp, msg.type, msg.urls);
            });
            await client.query(`INSERT INTO messages (chat_id, seq_index, sender, message_text, timestamp, message_type, urls)
         VALUES ${placeholders.join(', ')}`, values);
        }
        await client.query('COMMIT');
        const stats = {
            total: parsed.length,
            text: parsed.filter((m) => m.type === 'text').length,
            media: parsed.filter((m) => m.type === 'media').length,
            deleted: parsed.filter((m) => m.type === 'deleted').length,
            system: parsed.filter((m) => m.type === 'system').length,
            urlsCount: parsed.reduce((acc, m) => acc + m.urls.length, 0),
        };
        const skipEmbeddings = req.body?.skipEmbeddings === true || req.body?.skipEmbeddings === 'true';
        const embeddings = skipEmbeddings
            ? { status: 'skipped_by_request' }
            : await generatePendingEmbeddings({ chatId: Number(chat.id) });
        res.status(201).json({
            chat,
            stats,
            embeddings,
            preview: parsed.slice(0, 10),
        });
    }
    catch (err) {
        await client.query('ROLLBACK');
        console.error('Import failed:', err);
        res.status(500).json({ error: 'Failed to import conversation into PostgreSQL.' });
    }
    finally {
        client.release();
    }
});
