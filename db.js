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
    connectionTimeoutMillis: 5000,
    keepAlive: true,
});

pool.on('error', (err, client) => {
    console.error('[Database] Pool error:', err.message);
});

pool.on('connect', () => {
    console.log('[Database] New connection established');
});

const CONNECTIVITY_ERROR_CODES = new Set([
    'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND',
    'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN'
]);
const UNAVAILABLE_COOLDOWN_MS = 15000;
const UNAVAILABLE_LOG_INTERVAL_MS = 60000;

let unavailableUntil = 0;
let lastUnavailableLogAt = 0;
let databaseDown = false;

function isConnectivityError(err) {
    if (!err) return false;
    if (CONNECTIVITY_ERROR_CODES.has(err.code)) return true;

    const message = String(err.message || '');
    return message.includes('timeout exceeded when trying to connect')
        || message.includes('Connection terminated due to connection timeout')
        || message.includes('Connection terminated unexpectedly')
        || message.includes('Client has encountered a connection error');
}

function markDatabaseUnavailable(err) {
    unavailableUntil = Date.now() + UNAVAILABLE_COOLDOWN_MS;
    databaseDown = true;

    if (Date.now() - lastUnavailableLogAt >= UNAVAILABLE_LOG_INTERVAL_MS) {
        lastUnavailableLogAt = Date.now();
        console.error('[Database] Main database is unreachable, failing fast:', err.message);
    }
}

// Query with automatic retry and a circuit breaker for connectivity outages
async function query(text, params, retries = 3) {
    if (Date.now() < unavailableUntil) {
        throw new Error('Database temporarily unavailable');
    }

    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const result = await pool.query(text, params);

            if (databaseDown) {
                databaseDown = false;
                lastUnavailableLogAt = 0;
                console.log('[Database] Main database is reachable again.');
            }
            unavailableUntil = 0;

            return result;
        } catch (err) {
            if (isConnectivityError(err)) {
                // Retrying an unreachable database only keeps pool slots busy
                markDatabaseUnavailable(err);
                throw err;
            }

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

