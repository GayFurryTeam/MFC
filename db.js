const { Pool } = require('pg');
require('dotenv').config();

// Validate required environment variables
const requiredEnvVars = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingVars.length > 0) {
    console.error(`Missing required database environment variables: ${missingVars.join(', ')}`);
    console.error('Please check your .env file. See .env.example for reference.');
    process.exit(1);
}

// Log configuration (without password)
console.log('[Database] Configuration:', {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || '5432',
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    ssl: process.env.DB_SSL === 'true'
});

// PostgreSQL configuration with separate environment variables
const pool = new Pool({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    // Reduced pool size for stability
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
});

pool.on('error', (err, client) => {
    console.error('[Database] Pool error:', err.message);
});

pool.on('connect', () => {
    console.log('[Database] New connection established');
});

// Query with automatic retry
async function query(text, params, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            return await pool.query(text, params);
        } catch (err) {
            console.error(`[Database] Query attempt ${attempt}/${retries} failed:`, err.message);
            if (attempt === retries) {
                throw err;
            }
            // Wait before retry (exponential backoff)
            await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        }
    }
}

// Test connection on startup
async function testConnection() {
    try {
        const result = await pool.query('SELECT NOW()');
        console.log('[Database] Connection test successful:', result.rows[0].now);
        return true;
    } catch (err) {
        console.error('[Database] Connection test failed:', err.message);
        return false;
    }
}

// Graceful shutdown
async function closePool() {
    try {
        await pool.end();
        console.log('[Database] Pool closed');
    } catch (err) {
        console.error('[Database] Error closing pool:', err);
    }
}

process.on('SIGINT', closePool);
process.on('SIGTERM', closePool);

module.exports = {
    query,
    pool,
    closePool,
    testConnection
};

