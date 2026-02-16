const db = require('../db');

// Initialize the marriages table
async function initMarriageTable() {
    const query = `
        CREATE TABLE IF NOT EXISTS marriages (
            id SERIAL PRIMARY KEY,
            user1_id TEXT NOT NULL UNIQUE,
            user2_id TEXT NOT NULL UNIQUE,
            married_at TIMESTAMP DEFAULT NOW()
        );
    `;
    try {
        await db.query(query);
        console.log('[Marriage] Table initialized.');
    } catch (err) {
        console.error('[Marriage] Failed to initialize table:', err.message);
    }
}

// Get the marriage record for a user (either as user1 or user2)
async function getMarriage(userId) {
    const result = await db.query(
        `SELECT * FROM marriages WHERE user1_id = $1 OR user2_id = $1`,
        [userId]
    );
    return result.rows[0] || null;
}

// Get the partner ID for a user
async function getPartner(userId) {
    const marriage = await getMarriage(userId);
    if (!marriage) return null;
    return marriage.user1_id === userId ? marriage.user2_id : marriage.user1_id;
}

// Check if a user can propose (both users must be unmarried)
async function canPropose(proposerId, targetId) {
    if (proposerId === targetId) {
        return { ok: false, reason: 'Не можна одружитися з самим собою!' };
    }

    const proposerMarriage = await getMarriage(proposerId);
    if (proposerMarriage) {
        const partnerId = proposerMarriage.user1_id === proposerId
            ? proposerMarriage.user2_id
            : proposerMarriage.user1_id;
        return { ok: false, reason: `Ви вже одружені з <@${partnerId}>!` };
    }

    const targetMarriage = await getMarriage(targetId);
    if (targetMarriage) {
        return { ok: false, reason: `Цей користувач вже одружений!` };
    }

    return { ok: true };
}

// Create a marriage between two users
async function marry(user1Id, user2Id) {
    // Double-check both are free (race condition protection)
    const check1 = await getMarriage(user1Id);
    const check2 = await getMarriage(user2Id);
    if (check1 || check2) {
        throw new Error('Один з користувачів вже одружений.');
    }

    await db.query(
        `INSERT INTO marriages (user1_id, user2_id) VALUES ($1, $2)`,
        [user1Id, user2Id]
    );
}

// Divorce — remove the marriage record
async function divorce(userId) {
    const result = await db.query(
        `DELETE FROM marriages WHERE user1_id = $1 OR user2_id = $1 RETURNING *`,
        [userId]
    );

    if (result.rowCount === 0) {
        throw new Error('Ви не одружені.');
    }

    const row = result.rows[0];
    const partnerId = row.user1_id === userId ? row.user2_id : row.user1_id;
    return partnerId;
}

// Get server-wide marriage statistics
async function getStats() {
    const totalResult = await db.query(`SELECT COUNT(*) as total FROM marriages`);
    const total = parseInt(totalResult.rows[0].total);

    const longestResult = await db.query(
        `SELECT user1_id, user2_id, married_at FROM marriages ORDER BY married_at ASC LIMIT 1`
    );
    const longest = longestResult.rows[0] || null;

    const newestResult = await db.query(
        `SELECT user1_id, user2_id, married_at FROM marriages ORDER BY married_at DESC LIMIT 1`
    );
    const newest = newestResult.rows[0] || null;

    return { total, longest, newest };
}

// Get all marriages sorted by duration (longest first)
async function getAllMarriages(limit = 10) {
    const result = await db.query(
        `SELECT user1_id, user2_id, married_at FROM marriages ORDER BY married_at ASC LIMIT $1`,
        [limit]
    );
    return result.rows;
}

module.exports = {
    initMarriageTable,
    getMarriage,
    getPartner,
    canPropose,
    marry,
    divorce,
    getStats,
    getAllMarriages
};
