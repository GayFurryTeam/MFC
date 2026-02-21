/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const Logger = require('../utils/logger');
const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, '../config.json');
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

const CHANNELS = {
    STATUS: '1445284268657082468',
    DATE: '1445284280623173652',
    MEMBERS: '1312603013218570371'
};

// Cache for member stats to avoid spamming fetch
// Structure: { [guildId]: { stats: { ... }, timestamp: number } }
const memberStatsCache = new Map();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Fetches and calculates member statistics with caching
 * @param {import('discord.js').Guild} guild 
 * @returns {Promise<{ total: number, bots: number, humans: number, online: number, idle: number, dnd: number, offline: number }>}
 */
async function getMemberStats(guild) {
    const now = Date.now();
    const cached = memberStatsCache.get(guild.id);

    // Return cached data if fresh
    if (cached && (now - cached.timestamp < CACHE_TTL)) {
        return cached.stats;
    }

    // Fetch members if cache is likely incomplete
    if (guild.members.cache.size < guild.memberCount) {
        try {
            await guild.members.fetch();
        } catch (error) {
            console.error('[Stats] Failed to fetch members:', error);
        }
    }

    let online = 0;
    let dnd = 0;
    let idle = 0;
    const total = guild.memberCount;
    const bots = guild.members.cache.filter(m => m.user.bot).size;

    guild.members.cache.forEach(member => {
        if (member.user.bot) return;
        if (!member.presence) return;

        switch (member.presence.status) {
            case 'online': online++; break;
            case 'dnd': dnd++; break;
            case 'idle': idle++; break;
        }
    });

    const stats = {
        total,
        bots,
        humans: total - bots, // Approximation
        online,
        idle,
        dnd,
        offline: total - (online + idle + dnd) // Approximation
    };

    // Update cache
    memberStatsCache.set(guild.id, {
        stats,
        timestamp: now
    });

    return stats;
}

async function updateStats(client) {
    const config = getConfig();
    const guildId = config.guildId;
    if (!guildId) {
        console.warn('[Stats] guildId is not set in config.json');
        return;
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
        console.warn(`[Stats] Guild ${guildId} not found in cache`);
        return;
    }

    console.log(`[Stats] Updating stats for guild: ${guild.name}`);

    // 1. Status Channel
    try {
        const channel = guild.channels.cache.get(CHANNELS.STATUS);
        if (channel) {
            // Use the shared getMemberStats function
            const stats = await getMemberStats(guild);

            const newName = `🟢 ${stats.online}   🔴 ${stats.dnd}   🌙 ${stats.idle}`;
            if (channel.name !== newName) {
                await channel.setName(newName);
            }
        }
    } catch (error) {
        console.error('[Stats] Failed to update status channel:', error);
    }

    // 2. Date Channel
    try {
        const channel = guild.channels.cache.get(CHANNELS.DATE);
        if (channel) {
            const now = new Date();
            const formatter = new Intl.DateTimeFormat('uk-UA', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                timeZone: 'Europe/Kiev' // Ensure correct timezone
            });

            // Output example: "вівторок, 2 грудня"
            // Need to capitalize first letter
            let dateStr = formatter.format(now);
            dateStr = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);

            const newName = `📅 ${dateStr}`;
            if (channel.name !== newName) {
                await channel.setName(newName);
            }
        }
    } catch (error) {
        console.error('[Stats] Failed to update date channel:', error);
    }

    // 3. Member Channel
    try {
        const channel = guild.channels.cache.get(CHANNELS.MEMBERS);
        if (channel) {
            const memberCount = guild.memberCount;
            const newName = `💖・пухнастиків-${memberCount}`;

            if (channel.name !== newName) {
                await channel.setName(newName);
            }
        }
    } catch (error) {
        console.error('[Stats] Failed to update member channel:', error);
    }
}

function init(client) {
    // Run immediately
    updateStats(client);

    // Run every 15 minutes (900,000 ms)
    // Discord rate limit for channel rename is 2 per 10 minutes per channel.
    setInterval(() => updateStats(client), 15 * 60 * 1000);
}

module.exports = {
    init,
    updateStats,
    getMemberStats
};
