const fs = require('fs');
const path = require('path');
const db = require('../levelingDb');

// In-memory cooldown tracking
const xpCooldowns = new Map();

// Cleanup expired cooldowns every 5 minutes
setInterval(() => {
    const now = Date.now();
    for (const [userId, timestamp] of xpCooldowns) {
        if (now - timestamp > 120_000) {
            xpCooldowns.delete(userId);
        }
    }
}, 300_000);

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        const configFile = fs.readFileSync(configPath, 'utf8');
        const config = JSON.parse(configFile);
        return config;
    } catch (error) {
        return { features: { leveling: false }, leveling: {} };
    }
}

// XP needed to go from level N to level N+1
function getXpForLevel(level) {
    return Math.floor(5 * (level * level + 10.7 * level + 1));
}

// Total cumulative XP needed to reach a given level
function getTotalXpForLevel(level) {
    let total = 0;
    for (let i = 0; i < level; i++) {
        total += getXpForLevel(i);
    }
    return total;
}

// Calculate current level from total XP
function getLevelFromXp(totalXp) {
    let level = 0;
    let accumulated = 0;
    while (true) {
        const needed = getXpForLevel(level);
        if (accumulated + needed > totalXp) break;
        accumulated += needed;
        level++;
    }
    return level;
}

// Main function: add XP from a message
async function addXp(userId, messageLength, channelId, member) {
    const config = getConfig();
    if (!config.features?.leveling) return null;

    const lc = config.leveling || {};

    // Check ignored channels
    if (lc.ignoredChannels?.includes(channelId)) return null;

    // Check cooldown
    const cooldownMs = (lc.xpCooldown || 60) * 1000;
    const lastXp = xpCooldowns.get(userId);
    if (lastXp && Date.now() - lastXp < cooldownMs) return null;

    // Calculate hybrid XP
    const baseMin = lc.baseXpMin || 15;
    const baseMax = lc.baseXpMax || 25;
    const baseXp = Math.floor(Math.random() * (baseMax - baseMin + 1)) + baseMin;
    const lengthBonus = Math.min(
        Math.floor(messageLength / (lc.lengthBonusPerChars || 15)),
        lc.maxLengthBonus || 25
    );
    let totalXp = baseXp + lengthBonus;

    // Apply multiplier (highest applicable, not stacking)
    if (lc.xpMultipliers && member) {
        let highestMultiplier = 1;
        for (const [roleId, multiplier] of Object.entries(lc.xpMultipliers)) {
            if (member.roles.cache.has(roleId) && multiplier > highestMultiplier) {
                highestMultiplier = multiplier;
            }
        }
        totalXp = Math.floor(totalXp * highestMultiplier);
    }

    // Set cooldown
    xpCooldowns.set(userId, Date.now());

    // Upsert to DB
    const result = await db.query(
        `INSERT INTO user_levels (user_id, xp, level, total_messages)
         VALUES ($1, $2, 0, 1)
         ON CONFLICT (user_id) DO UPDATE
         SET xp = user_levels.xp + $2, total_messages = user_levels.total_messages + 1
         RETURNING xp, level`,
        [userId, totalXp]
    );

    const row = result.rows[0];
    const newLevel = getLevelFromXp(row.xp);
    const oldLevel = row.level;

    if (newLevel > oldLevel) {
        // Update level in DB
        await db.query(
            'UPDATE user_levels SET level = $2 WHERE user_id = $1',
            [userId, newLevel]
        );

        // Update roles
        if (member) {
            await checkAndUpdateTextRoles(member, newLevel);
        }

        // Send DM
        await sendLevelUpDm(member, newLevel);

        return { leveledUp: true, newLevel, xpGained: totalXp };
    }

    return { leveledUp: false, xpGained: totalXp };
}

async function checkAndUpdateTextRoles(member, newLevel) {
    const config = getConfig();
    const textRoles = config.leveling?.textRoles || {};

    // Find the highest applicable role
    const thresholds = Object.keys(textRoles)
        .map(Number)
        .sort((a, b) => b - a);

    let targetRoleId = null;
    for (const threshold of thresholds) {
        if (newLevel >= threshold) {
            targetRoleId = textRoles[String(threshold)];
            break;
        }
    }

    // All text role IDs for cleanup
    const allTextRoleIds = Object.values(textRoles);

    try {
        // Remove all text-level roles except the target
        const rolesToRemove = allTextRoleIds.filter(
            id => id !== targetRoleId && member.roles.cache.has(id)
        );
        for (const roleId of rolesToRemove) {
            await member.roles.remove(roleId);
        }

        // Add the target role if not already present
        if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
            await member.roles.add(targetRoleId);
        }
    } catch (error) {
        console.error(`[Leveling] Failed to update text roles for ${member.user.tag}:`, error.message);
    }
}

async function sendLevelUpDm(member, newLevel) {
    if (!member) return;
    try {
        await member.send(
            `🎉 Вітаю! Ти досяг **${newLevel} рівня** на сервері! Продовжуй спілкуватися!`
        );
    } catch {
        // User has DMs disabled — silently ignore
    }
}

async function getUserData(userId) {
    const result = await db.query(
        'SELECT * FROM user_levels WHERE user_id = $1',
        [userId]
    );
    if (result.rows.length === 0) {
        return { user_id: userId, xp: 0, level: 0, total_messages: 0 };
    }
    return result.rows[0];
}

async function getRank(userId) {
    const result = await db.query(
        `SELECT COUNT(*) + 1 as rank FROM user_levels
         WHERE xp > COALESCE((SELECT xp FROM user_levels WHERE user_id = $1), 0)`,
        [userId]
    );
    return parseInt(result.rows[0].rank);
}

async function getLeaderboard(limit = 10, offset = 0) {
    const [data, countResult] = await Promise.all([
        db.query(
            'SELECT user_id, xp, level, total_messages FROM user_levels ORDER BY xp DESC LIMIT $1 OFFSET $2',
            [limit, offset]
        ),
        db.query('SELECT COUNT(*) as total FROM user_levels WHERE xp > 0'),
    ]);
    return {
        rows: data.rows,
        total: parseInt(countResult.rows[0].total),
    };
}

module.exports = {
    addXp,
    getUserData,
    getRank,
    getLeaderboard,
    getLevelFromXp,
    getXpForLevel,
    getTotalXpForLevel,
    checkAndUpdateTextRoles,
};
