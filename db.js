const { Pool } = require('pg');

// Only load .env file for local development
// In Coolify, environment variables are already set
if (!process.env.DB_CONNECTION_STRING) {
    require('dotenv').config();
}

// NOTE: Supabase uses self-signed certificates, so we must disable verification.
// This is safe because we're connecting to a trusted provider over HTTPS.
const pool = new Pool({
    connectionString: process.env.DB_CONNECTION_STRING,
    ssl: {
        rejectUnauthorized: false
    }
});

pool.on('error', (err, client) => {
    console.error('Unexpected database error:', err);
});

// Graceful shutdown
async function closePool() {
    try {
        await pool.end();
        console.log('Database pool closed');
    } catch (err) {
        console.error('Error closing database pool:', err);
    }
}

process.on('SIGINT', closePool);
process.on('SIGTERM', closePool);

module.exports = {
    query: (text, params) => pool.query(text, params),
    pool: pool,
    closePool
};
