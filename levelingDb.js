const { Pool } = require('pg');
require('dotenv').config();

if (!process.env.LEVELING_DB_URL) {
    console.error('Missing LEVELING_DB_URL environment variable for leveling database.');
    console.error('Please set it in your .env file. See .env.example for reference.');
    process.exit(1);
}

console.log('[LevelingDB] Connecting to leveling database...');

const pool = new Pool({
    connectionString: process.env.LEVELING_DB_URL,
    ssl: { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
    console.error('[LevelingDB] Pool error:', err.message);
});

pool.on('connect', () => {
    console.log('[LevelingDB] New connection established');
});

async function query(text, params, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            return await pool.query(text, params);
        } catch (err) {
            console.error(`[LevelingDB] Query attempt ${attempt}/${retries} failed:`, err.message);
            if (attempt === retries) {
                throw err;
            }
            await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
    }
}

async function testConnection() {
    try {
        const result = await pool.query('SELECT NOW()');
        console.log('[LevelingDB] Connection test successful:', result.rows[0].now);
        return true;
    } catch (err) {
        console.error('[LevelingDB] Connection test failed:', err.message);
        return false;
    }
}

async function closePool() {
    try {
        await pool.end();
        console.log('[LevelingDB] Pool closed');
    } catch (err) {
        console.error('[LevelingDB] Error closing pool:', err);
    }
}

module.exports = {
    query,
    pool,
    closePool,
    testConnection,
};
