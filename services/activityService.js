const db = require('../db');

// Presence updates arrive in bursts (especially right after a restart).
// Batch them into a few multi-row upserts instead of one query per user.
const FLUSH_INTERVAL_MS = 5000;
const MAX_BATCH_SIZE = 100;

let pendingActivity = new Map();
let flushTimer = null;
let isFlushing = false;

async function init() {
    try {
        await db.query(`
            CREATE TABLE IF NOT EXISTS user_activity (
                user_id TEXT PRIMARY KEY,
                username TEXT,
                last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        // Enable RLS if needed, but for now just keep it simple
    } catch (error) {
        console.error('Failed to initialize user_activity table:', error);
    }
}

function scheduleFlush() {
    if (flushTimer) return;

    flushTimer = setTimeout(() => {
        flushTimer = null;
        flushActivity();
    }, FLUSH_INTERVAL_MS);

    if (typeof flushTimer.unref === 'function') {
        flushTimer.unref();
    }
}

function queueActivity(userId, username) {
    pendingActivity.set(userId, username || userId);
    scheduleFlush();
}

async function flushActivity() {
    if (isFlushing || pendingActivity.size === 0) return;

    isFlushing = true;

    const entries = [...pendingActivity.entries()];
    pendingActivity.clear();

    try {
        for (let offset = 0; offset < entries.length; offset += MAX_BATCH_SIZE) {
            const chunk = entries.slice(offset, offset + MAX_BATCH_SIZE);
            const params = [];
            const rows = chunk.map(([userId, username], index) => {
                params.push(userId, username);
                return `($${index * 2 + 1}, $${index * 2 + 2}, CURRENT_TIMESTAMP)`;
            });

            await db.query(
                `INSERT INTO user_activity (user_id, username, last_seen)
                 VALUES ${rows.join(', ')}
                 ON CONFLICT (user_id)
                 DO UPDATE SET last_seen = CURRENT_TIMESTAMP, username = EXCLUDED.username`,
                params
            );
        }
    } catch (error) {
        console.error(`[Activity] Failed to flush ${entries.length} activity updates:`, error.message);
    } finally {
        isFlushing = false;
        if (pendingActivity.size > 0) {
            scheduleFlush();
        }
    }
}

async function updateActivity(userId, username) {
    queueActivity(userId, username);
}

async function getLastSeen(userId) {
    try {
        const res = await db.query('SELECT last_seen FROM user_activity WHERE user_id = $1', [userId]);
        if (res.rows.length > 0) {
            return res.rows[0].last_seen;
        }
        return null;
    } catch (error) {
        console.error(`Failed to get last seen for user ${userId}:`, error);
        return null;
    }
}

module.exports = {
    init,
    updateActivity,
    flushActivity,
    getLastSeen
};
