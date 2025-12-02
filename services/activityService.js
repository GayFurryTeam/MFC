const db = require('../db');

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

async function updateActivity(userId, username) {
    try {
        await db.query(
            `INSERT INTO user_activity (user_id, username, last_seen)
             VALUES ($1, $2, CURRENT_TIMESTAMP)
             ON CONFLICT (user_id)
             DO UPDATE SET last_seen = CURRENT_TIMESTAMP, username = $2`,
            [userId, username]
        );
    } catch (error) {
        console.error(`Failed to update activity for user ${userId}:`, error);
    }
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
    getLastSeen
};
