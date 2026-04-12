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
        return JSON.parse(configFile);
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

function isTooShort(content) {
    const cleaned = content.replace(/\s+/g, '');
    return cleaned.length < MIN_MESSAGE_LENGTH;
}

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

function isEmojiSpam(content) {
    const letters = content.replace(/[\s\p{Emoji_Presentation}\p{Extended_Pictographic}\p{So}]/gu, '');
    return letters.length < MIN_MESSAGE_LENGTH && content.length > 0;
}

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

function isDuplicate(userId, content) {
    const recent = recentMessages.get(userId) || [];
    for (const msg of recent) {
        if (similarity(content, msg.content) >= DUPLICATE_THRESHOLD) {
            return true;
        }
    }
    return false;
}

function trackMessage(userId, content) {
    const recent = recentMessages.get(userId) || [];
    recent.push({ content, timestamp: Date.now() });
    if (recent.length > MAX_RECENT_MESSAGES) {
        recent.shift();
    }
    recentMessages.set(userId, recent);
}

function isSpamming(userId) {
    const now = Date.now();
    const data = spamScores.get(userId) || { score: 0, lastDecay: now };

    const elapsed = now - data.lastDecay;
    const decayAmount = Math.floor(elapsed / SPAM_SCORE_DECAY_MS);
    if (decayAmount > 0) {
        data.score = Math.max(0, data.score - decayAmount);
        data.lastDecay = now;
    }

    data.score++;
    spamScores.set(userId, data);

    return data.score > SPAM_SCORE_LIMIT;
}

function checkAntiAbuse(userId, content) {
    if (isTooShort(content)) return 'too_short';
    if (isRepeatedChars(content)) return 'repeated_chars';
    if (isEmojiSpam(content)) return 'emoji_spam';
    if (isDuplicate(userId, content)) return 'duplicate';
    if (isSpamming(userId)) return 'spam_rate';
    return null;
}

async function checkAndUpdateTextRoles(member, newLevel) {
    const config = getConfig();
    const textRoles = config.leveling?.textRoles || {};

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

    const allTextRoleIds = Object.values(textRoles);

    try {
        const rolesToRemove = allTextRoleIds.filter(
            id => id !== targetRoleId && member.roles.cache.has(id)
        );
        for (const roleId of rolesToRemove) {
            await member.roles.remove(roleId);
        }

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
            `<@${member.id}> РґРѕСЃСЏРі **${newLevel} СЂС–РІРЅСЏ**! РџСЂРѕРґРѕРІР¶СѓР№ СЃРїС–Р»РєСѓРІР°С‚РёСЃСЏ!`
        );
    } catch (error) {
        console.error('[Leveling] Failed to announce level up:', error.message);
    }
}

async function syncLevelState(userId, xp, storedLevel, member, options = {}) {
    const { announce = false, source = 'unknown', previousXp = null } = options;
    let normalizedXp = xp;
    let normalizedLevel = storedLevel;
    let repaired = false;

    const requiredBaseXp = getTotalXpForLevel(storedLevel);
    if (normalizedXp < requiredBaseXp) {
        normalizedXp = requiredBaseXp;
        repaired = true;
        await db.query('UPDATE user_levels SET xp = $2 WHERE user_id = $1', [userId, normalizedXp]);
        console.log(`[Leveling] Silent XP repair for ${userId}: ${xp} -> ${normalizedXp} (level ${storedLevel}, source: ${source})`);
    }

    const computedLevel = getLevelFromXp(normalizedXp);
    const previousComputedLevel = previousXp === null ? storedLevel : getLevelFromXp(Math.max(0, previousXp));
    const leveledUp = computedLevel > previousComputedLevel;
    const levelChanged = computedLevel !== normalizedLevel;

    if (levelChanged) {
        normalizedLevel = computedLevel;
        repaired = true;
        await db.query('UPDATE user_levels SET level = $2 WHERE user_id = $1', [userId, normalizedLevel]);
        console.log(`[Leveling] Silent level repair for ${userId}: ${storedLevel} -> ${normalizedLevel} (xp ${normalizedXp}, source: ${source})`);
    }

    if (levelChanged && member) {
        await checkAndUpdateTextRoles(member, normalizedLevel);
    }

    if (leveledUp && announce) {
        await announceLevelUp(member, normalizedLevel);
    }

    return {
        xp: normalizedXp,
        level: normalizedLevel,
        leveledUp,
        repaired,
    };
}

// Main function: add XP from a message
async function addXp(userId, messageContent, channel, member) {
    const config = getConfig();
    if (!config.features?.leveling) return null;

    const lc = config.leveling || {};
    const channelId = channel.id;
    const parentId = channel.parentId;

    if (lc.ignoredChannels?.includes(channelId)) return null;
    if (parentId && lc.ignoredCategories?.includes(parentId)) return null;
    if (!parentId && lc.ignoreNoCategory) return null;

    const cooldownMs = (lc.xpCooldown || 60) * 1000;
    const lastXp = xpCooldowns.get(userId);
    if (lastXp && Date.now() - lastXp < cooldownMs) return null;

    const abuseReason = checkAntiAbuse(userId, messageContent);
    trackMessage(userId, messageContent);
    if (abuseReason) return null;

    const messageLength = messageContent.length;
    const baseMin = lc.baseXpMin || 15;
    const baseMax = lc.baseXpMax || 25;
    const baseXp = Math.floor(Math.random() * (baseMax - baseMin + 1)) + baseMin;
    const lengthBonus = Math.min(
        Math.floor(messageLength / (lc.lengthBonusPerChars || 15)),
        lc.maxLengthBonus || 25
    );
    let totalXp = baseXp + lengthBonus;

    if (lc.xpMultipliers && member) {
        let highestMultiplier = 1;
        for (const [roleId, multiplier] of Object.entries(lc.xpMultipliers)) {
            if (member.roles.cache.has(roleId) && multiplier > highestMultiplier) {
                highestMultiplier = multiplier;
            }
        }
        totalXp = Math.floor(totalXp * highestMultiplier);
    }

    xpCooldowns.set(userId, Date.now());

    const result = await db.query(
        `INSERT INTO user_levels (user_id, xp, level, total_messages)
         VALUES ($1, $2, 0, 1)
         ON CONFLICT (user_id) DO UPDATE
         SET xp = user_levels.xp + $2, total_messages = user_levels.total_messages + 1
         RETURNING xp, level`,
        [userId, totalXp]
    );

    const row = result.rows[0];
    const syncResult = await syncLevelState(userId, row.xp, row.level, member, {
        announce: true,
        source: 'text_xp',
        previousXp: row.xp - totalXp,
    });

    return {
        leveledUp: syncResult.leveledUp,
        newLevel: syncResult.level,
        xpGained: totalXp,
    };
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
    const syncResult = await syncLevelState(userId, data.xp, data.level, null, {
        announce: false,
        source: 'get_user_data',
    });

    return {
        ...data,
        xp: syncResult.xp,
        level: syncResult.level,
    };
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
    syncLevelState,
};
