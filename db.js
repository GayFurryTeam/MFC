const { Pool } = require('pg');
require('dotenv').config();

// WARNING: rejectUnauthorized: false disables SSL certificate verification
// This is a security risk in production. Consider using proper SSL certificates.
const pool = new Pool({
    connectionString: process.env.DB_CONNECTION_STRING,
    ssl: process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: true }  // Secure in production
        : { rejectUnauthorized: false } // Dev/testing only
});

if (process.env.NODE_ENV !== 'production') {
    console.warn('⚠️  SSL certificate verification is DISABLED. Use only in development!');
}

pool.on('error', (err, client) => {
    console.error('Unexpected database error:', err);
    // Don't exit in production - try to recover
    if (process.env.NODE_ENV !== 'production') {
        process.exit(-1);
    }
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
