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

// Supabase PostgreSQL configuration with separate environment variables
const pool = new Pool({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    // SSL is required for Supabase, optional for local development
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    // Connection pool settings optimized for Supabase
    max: 20,                        // Maximum number of clients in the pool
    idleTimeoutMillis: 30000,       // Close idle clients after 30 seconds
    connectionTimeoutMillis: 10000, // Return error after 10 seconds if no connection
});

pool.on('error', (err, client) => {
    console.error('Unexpected database error:', err);
});

pool.on('connect', () => {
    console.log('Database connection established');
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
