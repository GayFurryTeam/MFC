const fs = require('fs');
const path = require('path');
const db = require('../levelingDb');
const levelingService = require('./levelingService');

// Active voice sessions: userId -> { joinTimestamp, channelId, guildId }
const activeSessions = new Map();
let periodicInterval = null;
let botClient = null;

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch {
        return { features: { leveling: false }, leveling: {} };
    }
}

// Initialize: resume tracking for users already in voice, start periodic flush
async function init(client) {
    const config = getConfig();
    if (!config.features?.leveling) return;

    botClient = client;

    // Resume existing voice sessions
    for (const guild of client.guilds.cache.values()) {
        for (const [, voiceState] of guild.voiceStates.cache) {
            if (voiceState.member?.user.bot) continue;
            if (!voiceState.channelId) continue;

            if (isValidVoiceSession(voiceState)) {
                activeSessions.set(voiceState.member.id, {
                    joinTimestamp: Date.now(),
                    channelId: voiceState.channelId,
                    guildId: guild.id,
                });
            }
        }
    }

    console.log(`[VoiceTracking] Resumed ${activeSessions.size} active voice sessions.`);

    // Start periodic flush (every 60 seconds)
    if (periodicInterval) clearInterval(periodicInterval);
    periodicInterval = setInterval(() => periodicUpdate(client), 60_000);
}

// Check if a channel has at least one non-bot member with mic on
function channelHasMicOn(channel) {
    if (!channel) return false;
    return channel.members.some(m => !m.user.bot && !m.voice.selfMute && !m.voice.serverMute);
}

// Check if a voice state counts as valid (not deafened, not alone, at least one mic on)
function isValidVoiceSession(voiceState) {
    if (voiceState.selfDeaf || voiceState.serverDeaf) return false;
    if (!voiceState.channel) return false;

    const nonBotMembers = voiceState.channel.members.filter(m => !m.user.bot);
    if (nonBotMembers.size < 2) return false;

    return channelHasMicOn(voiceState.channel);
}

// Get count of non-bot, non-deafened members in a channel
function getEligibleMembers(channel) {
    if (!channel) return [];
    return channel.members.filter(m => !m.user.bot && !m.voice.selfDeaf && !m.voice.serverDeaf);
}

// Start tracking a user
function startTracking(userId, channelId, guildId) {
    activeSessions.set(userId, {
        joinTimestamp: Date.now(),
        channelId,
        guildId,
    });
}

// Voice XP rate: 0.175 XP per second (~10.5 XP/min, 630 XP/hour)
const VOICE_XP_PER_SECOND = 0.175;

// Flush accumulated time for a user and save to DB
async function flushTime(userId, member) {
    const session = activeSessions.get(userId);
    if (!session) return 0;

    const elapsed = Math.floor((Date.now() - session.joinTimestamp) / 1000);
    if (elapsed <= 0) return 0;

    // Reset timestamp for ongoing sessions
    session.joinTimestamp = Date.now();

    const result = await db.query(
        `INSERT INTO user_voice_time (user_id, total_seconds)
         VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE
         SET total_seconds = user_voice_time.total_seconds + $2
         RETURNING total_seconds`,
        [userId, elapsed]
    );

    const totalSeconds = result.rows[0].total_seconds;

    if (member) {
        await checkAndUpdateVoiceRoles(member, totalSeconds);
    }

    // Award voice XP
    await awardVoiceXp(userId, elapsed, member);

    return totalSeconds;
}

// Add XP based on voice time
async function awardVoiceXp(userId, elapsedSeconds, member) {
    const config = getConfig();
    if (!config.features?.leveling) return;

    const voiceXp = Math.floor(elapsedSeconds * VOICE_XP_PER_SECOND);
    if (voiceXp <= 0) return;

    const result = await db.query(
        `INSERT INTO user_levels (user_id, xp, level, total_messages)
         VALUES ($1, $2, 0, 0)
         ON CONFLICT (user_id) DO UPDATE
         SET xp = user_levels.xp + $2
         RETURNING xp, level`,
        [userId, voiceXp]
    );

    const row = result.rows[0];
    const newLevel = levelingService.getLevelFromXp(row.xp);
    const oldLevel = row.level;

    if (newLevel > oldLevel) {
        await db.query(
            'UPDATE user_levels SET level = $2 WHERE user_id = $1',
            [userId, newLevel]
        );

        if (member) {
            await levelingService.checkAndUpdateTextRoles(member, newLevel);
        }
    }
}

// Stop tracking and flush
async function stopTracking(userId, member) {
    if (!activeSessions.has(userId)) return;
    await flushTime(userId, member);
    activeSessions.delete(userId);
}

// Main handler for VoiceStateUpdate
async function handleVoiceStateUpdate(oldState, newState) {
    const config = getConfig();
    if (!config.features?.leveling) return;

    const userId = newState.member?.id || oldState.member?.id;
    if (!userId) return;

    const oldChannel = oldState.channel;
    const newChannel = newState.channel;
    const member = newState.member || oldState.member;
    const guildId = newState.guild?.id || oldState.guild?.id;

    // Case 1: User joined voice (no old channel)
    if (!oldState.channelId && newState.channelId) {
        await handleJoin(userId, newState, guildId);
        // Check if existing solo user in the channel now has company
        await checkChannelBecameActive(newChannel, guildId);
        return;
    }

    // Case 2: User left voice (no new channel)
    if (oldState.channelId && !newState.channelId) {
        await stopTracking(userId, member);
        // Check if someone is now alone in old channel
        await checkChannelBecameSolo(oldChannel);
        return;
    }

    // Case 3: User moved channels
    if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
        await stopTracking(userId, member);
        await handleJoin(userId, newState, guildId);
        await checkChannelBecameSolo(oldChannel);
        await checkChannelBecameActive(newChannel, guildId);
        return;
    }

    // Case 4: State change (same channel)
    if (oldState.channelId === newState.channelId) {
        const wasDeaf = oldState.selfDeaf || oldState.serverDeaf;
        const isDeaf = newState.selfDeaf || newState.serverDeaf;

        if (!wasDeaf && isDeaf) {
            // Became deafened — stop tracking
            await stopTracking(userId, member);
            await checkChannelEligibility(newChannel, guildId);
            return;
        }

        if (wasDeaf && !isDeaf) {
            // Undeafened — start tracking if channel is valid
            if (isValidVoiceSession(newState)) {
                startTracking(userId, newState.channelId, guildId);
            }
            await checkChannelBecameActive(newChannel, guildId);
            return;
        }

        const wasMuted = oldState.selfMute || oldState.serverMute;
        const isMuted = newState.selfMute || newState.serverMute;

        if (wasMuted !== isMuted) {
            // Mic state changed — re-check all members in channel
            await checkChannelEligibility(newChannel, guildId);
        }
    }
}

async function handleJoin(userId, voiceState, guildId) {
    if (isValidVoiceSession(voiceState)) {
        startTracking(userId, voiceState.channelId, guildId);
    }
}

// When someone leaves, check if remaining users are now alone
async function checkChannelBecameSolo(channel) {
    if (!channel) return;
    const eligible = getEligibleMembers(channel);

    if (eligible.size < 2) {
        // Stop tracking all remaining members in this channel
        for (const [memberId, member] of eligible) {
            if (activeSessions.has(memberId)) {
                await stopTracking(memberId, member);
            }
        }
    }
}

// When someone joins, check if previously solo users should start tracking
async function checkChannelBecameActive(channel, guildId) {
    if (!channel) return;
    const eligible = getEligibleMembers(channel);

    if (eligible.size >= 2) {
        for (const [memberId] of eligible) {
            if (!activeSessions.has(memberId)) {
                startTracking(memberId, channel.id, guildId);
            }
        }
    }
}

// Re-check eligibility for all tracked users in a channel
async function checkChannelEligibility(channel, guildId) {
    if (!channel) return;
    const eligible = getEligibleMembers(channel);

    if (eligible.size < 2) {
        for (const [memberId, member] of eligible) {
            if (activeSessions.has(memberId)) {
                await stopTracking(memberId, member);
            }
        }
    } else {
        for (const [memberId] of eligible) {
            if (!activeSessions.has(memberId)) {
                startTracking(memberId, channel.id, guildId);
            }
        }
    }
}

// Periodic update: flush all active sessions (saves incrementally)
async function periodicUpdate(client) {
    const config = getConfig();
    if (!config.features?.leveling) return;

    for (const [userId, session] of activeSessions) {
        try {
            const guild = client.guilds.cache.get(session.guildId);
            if (!guild) {
                activeSessions.delete(userId);
                continue;
            }

            const voiceState = guild.voiceStates.cache.get(userId);
            if (!voiceState || !voiceState.channelId) {
                // User left voice without event firing (shouldn't happen, but safety)
                await flushTime(userId, null);
                activeSessions.delete(userId);
                continue;
            }

            if (!isValidVoiceSession(voiceState)) {
                await stopTracking(userId, voiceState.member);
                continue;
            }

            // Flush accumulated time (resets joinTimestamp inside)
            await flushTime(userId, voiceState.member);
        } catch (error) {
            console.error(`[VoiceTracking] Periodic update error for ${userId}:`, error.message);
        }
    }
}

async function checkAndUpdateVoiceRoles(member, totalSeconds) {
    const config = getConfig();
    const voiceRoles = config.leveling?.voiceRoles || {};

    const thresholds = Object.keys(voiceRoles)
        .map(Number)
        .sort((a, b) => b - a);

    let targetRoleId = null;
    for (const threshold of thresholds) {
        if (totalSeconds >= threshold) {
            targetRoleId = voiceRoles[String(threshold)];
            break;
        }
    }

    const allVoiceRoleIds = Object.values(voiceRoles);

    try {
        const rolesToRemove = allVoiceRoleIds.filter(
            id => id !== targetRoleId && member.roles.cache.has(id)
        );
        for (const roleId of rolesToRemove) {
            await member.roles.remove(roleId);
        }

        if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
            await member.roles.add(targetRoleId);
        }
    } catch (error) {
        console.error(`[VoiceTracking] Failed to update voice roles for ${member.user.tag}:`, error.message);
    }
}

async function getVoiceTime(userId) {
    const result = await db.query(
        'SELECT total_seconds FROM user_voice_time WHERE user_id = $1',
        [userId]
    );
    if (result.rows.length === 0) return 0;
    return result.rows[0].total_seconds;
}

async function getVoiceLeaderboard(limit = 10, offset = 0) {
    const [data, countResult] = await Promise.all([
        db.query(
            'SELECT user_id, total_seconds FROM user_voice_time ORDER BY total_seconds DESC LIMIT $1 OFFSET $2',
            [limit, offset]
        ),
        db.query('SELECT COUNT(*) as total FROM user_voice_time WHERE total_seconds > 0'),
    ]);
    return {
        rows: data.rows,
        total: parseInt(countResult.rows[0].total),
    };
}

function formatVoiceTime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);

    const parts = [];
    if (days > 0) parts.push(`${days}д`);
    if (hours > 0) parts.push(`${hours}г`);
    if (minutes > 0 || parts.length === 0) parts.push(`${minutes}хв`);

    return parts.join(' ');
}

module.exports = {
    init,
    handleVoiceStateUpdate,
    getVoiceTime,
    getVoiceLeaderboard,
    formatVoiceTime,
    checkAndUpdateVoiceRoles,
};
