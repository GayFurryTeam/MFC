const fs = require('fs');
const path = require('path');
const db = require('../levelingDb');

// In-memory cooldown tracking
const xpCooldowns = new Map();

// Anti-abuse: recent messages per user (userId -> [{ content, timestamp }])
const recentMessages = new Map();

// Anti-abuse: spam score per user (userId -> { score, lastDecay })
const spamScores = new Map();

// Anti-abuse constants
const MIN_MESSAGE_LENGTH = 3;
const MAX_RECENT_MESSAGES = 5;
const DUPLICATE_THRESHOLD = 0.8;
const SPAM_SCORE_LIMIT = 8;
const SPAM_SCORE_DECAY_MS = 30_000;
const REPEATED_CHAR_RATIO = 0.7;

// Cleanup expired data every 5 minutes
setInterval(() => {
    const now = Date.now();
    for (const [userId, timestamp] of xpCooldowns) {
        if (now - timestamp > 120_000) {
            xpCooldowns.delete(userId);
        }
    }
    for (const [userId, messages] of recentMessages) {
        const fresh = messages.filter(m => now - m.timestamp < 300_000);
        if (fresh.length === 0) {
            recentMessages.delete(userId);
        } else {
            recentMessages.set(userId, fresh);
        }
    }
    for (const [userId, data] of spamScores) {
        if (now - data.lastDecay > 600_000) {
            spamScores.delete(userId);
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
// Steep quadratic curve: leveling is a long-term commitment
const XP_QUADRATIC = 100;
const XP_LINEAR = 500;
const XP_BASE = 1000;

function getXpForLevel(level) {
    return XP_QUADRATIC * level * level + XP_LINEAR * level + XP_BASE;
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

// --- Anti-abuse helpers ---

// Check if message is too short to earn XP
function isTooShort(content) {
    const cleaned = content.replace(/\s+/g, '');
    return cleaned.length < MIN_MESSAGE_LENGTH;
}

// Check if message is mostly repeated characters (e.g. "aaaaaaa", "hahaha")
function isRepeatedChars(content) {
    const cleaned = content.replace(/\s+/g, '').toLowerCase();
    if (cleaned.length < 4) return false;

    const charCounts = {};
    for (const char of cleaned) {
        charCounts[char] = (charCounts[char] || 0) + 1;
    }

    const maxCount = Math.max(...Object.values(charCounts));
    return maxCount / cleaned.length >= REPEATED_CHAR_RATIO;
}

// Check if message is mostly emoji/special characters (non-letter content)
function isEmojiSpam(content) {
    const letters = content.replace(/[\s\p{Emoji_Presentation}\p{Extended_Pictographic}\p{So}]/gu, '');
    return letters.length < MIN_MESSAGE_LENGTH && content.length > 0;
}

// Simple similarity check (Jaccard on words)
function similarity(a, b) {
    const wordsA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
    const wordsB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
    if (wordsA.size === 0 && wordsB.size === 0) return 1;
    if (wordsA.size === 0 || wordsB.size === 0) return 0;

    let intersection = 0;
    for (const word of wordsA) {
        if (wordsB.has(word)) intersection++;
    }
    const union = new Set([...wordsA, ...wordsB]).size;
    return intersection / union;
}

// Check if message is duplicate/similar to recent messages
function isDuplicate(userId, content) {
    const recent = recentMessages.get(userId) || [];
    for (const msg of recent) {
        if (similarity(content, msg.content) >= DUPLICATE_THRESHOLD) {
            return true;
        }
    }
    return false;
}

// Track message for anti-abuse
function trackMessage(userId, content) {
    const recent = recentMessages.get(userId) || [];
    recent.push({ content, timestamp: Date.now() });
    if (recent.length > MAX_RECENT_MESSAGES) {
        recent.shift();
    }
    recentMessages.set(userId, recent);
}

// Update and check spam score (returns true if spamming)
function isSpamming(userId) {
    const now = Date.now();
    const data = spamScores.get(userId) || { score: 0, lastDecay: now };

    // Decay score over time
    const elapsed = now - data.lastDecay;
    const decayAmount = Math.floor(elapsed / SPAM_SCORE_DECAY_MS);
    if (decayAmount > 0) {
        data.score = Math.max(0, data.score - decayAmount);
        data.lastDecay = now;
    }

    // Increment score
    data.score++;
    spamScores.set(userId, data);

    return data.score > SPAM_SCORE_LIMIT;
}

// Full anti-abuse check — returns reason string if blocked, null if OK
function checkAntiAbuse(userId, content) {
    if (isTooShort(content)) return 'too_short';
    if (isRepeatedChars(content)) return 'repeated_chars';
    if (isEmojiSpam(content)) return 'emoji_spam';
    if (isDuplicate(userId, content)) return 'duplicate';
    if (isSpamming(userId)) return 'spam_rate';
    return null;
}

// Main function: add XP from a message
async function addXp(userId, messageContent, channel, member) {
    const config = getConfig();
    if (!config.features?.leveling) return null;

    const lc = config.leveling || {};
    const channelId = channel.id;
    const parentId = channel.parentId;

    // Check ignored channels
    if (lc.ignoredChannels?.includes(channelId)) return null;

    // Check ignored categories
    if (parentId && lc.ignoredCategories?.includes(parentId)) return null;

    // Check channels without a category
    if (!parentId && lc.ignoreNoCategory) return null;

    // Check cooldown
    const cooldownMs = (lc.xpCooldown || 60) * 1000;
    const lastXp = xpCooldowns.get(userId);
    if (lastXp && Date.now() - lastXp < cooldownMs) return null;

    // Anti-abuse checks
    const abuseReason = checkAntiAbuse(userId, messageContent);
    trackMessage(userId, messageContent);
    if (abuseReason) return null;

    // Calculate hybrid XP
    const messageLength = messageContent.length;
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
    let currentXp = row.xp;
    const oldLevel = row.level;
    
    // Автоматично виправляємо дефіцит XP у базі при нарахуванні, якщо їх XP впало нижче їхнього поточного рівня
    const requiredBaseXp = getTotalXpForLevel(oldLevel);
    if (currentXp < requiredBaseXp + totalXp) {
        currentXp = requiredBaseXp + totalXp;
        await db.query('UPDATE user_levels SET xp = $2 WHERE user_id = $1', [userId, currentXp]);
    }

    const newLevel = getLevelFromXp(currentXp);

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

        // Announce level up in public channel
        await announceLevelUp(member, newLevel);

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

async function announceLevelUp(member, newLevel) {
    if (!member) return;
    try {
        const config = getConfig();
        const channelId = config.leveling?.levelUpChannelId;
        if (!channelId) return;

        const channel = member.guild.channels.cache.get(channelId);
        if (!channel) return;

        await channel.send(
            `<@${member.id}> досяг **${newLevel} рівня**! Продовжуй спілкуватися!`
        );
    } catch (error) {
        console.error(`[Leveling] Failed to announce level up:`, error.message);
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
    
    const data = result.rows[0];
    const requiredBase = getTotalXpForLevel(data.level);
    
    // Авто-виправлення дефіциту у БД при запиті даних
    if (data.xp < requiredBase) {
        data.xp = requiredBase;
        // Оновлюємо у БД асинхронно без чекання, або з await (тут await)
        await db.query('UPDATE user_levels SET xp = $2 WHERE user_id = $1', [userId, requiredBase]);
    }
    
    return data;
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
