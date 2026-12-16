import { createApp } from './app.js';
import { env } from './config/env.js';
import { initDatabase } from './db/pool.js';
async function main() {
    await initDatabase();
    const app = createApp();
    app.listen(env.port, () => {
        console.log(`Recall server listening on http://localhost:${env.port}`);
    });
}
main().catch((err) => {
    console.error('Failed to start Recall server:', err);
    process.exit(1);
});
