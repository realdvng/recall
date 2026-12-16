import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from '../config/env.js';
const { Pool } = pg;
export const pool = new Pool({
    connectionString: env.databaseUrl,
});
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export async function initDatabase() {
    const schemaPath = path.resolve(__dirname, 'schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf-8');
    await pool.query(sql);
}
