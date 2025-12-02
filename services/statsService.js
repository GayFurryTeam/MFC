const Logger = require('../utils/logger');

const CHANNELS = {
    STATUS: '1445284268657082468',
    DATE: '1445284280623173652',
    MEMBERS: '1312603013218570371'
};

async function updateStats(client) {
    const guildId = process.env.GUILD_ID;
    if (!guildId) return;

    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;

    // 1. Status Channel
    try {
        const channel = guild.channels.cache.get(CHANNELS.STATUS);
        if (channel) {
            // Fetch all members to ensure cache is populated for presence
            // Only fetch if cache is significantly smaller than member count (e.g. < 90%)
            // or if we haven't fetched in a while? 
            // For simplicity, just check if cache size < memberCount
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

            guild.members.cache.forEach(member => {
                if (member.user.bot) return;
                if (!member.presence) return;

                switch (member.presence.status) {
                    case 'online': online++; break;
                    case 'dnd': dnd++; break;
                    case 'idle': idle++; break;
                }
            });

            const newName = `🟢 ${online}   🔴 ${dnd}   🌙 ${idle}`;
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
            const newName = `💖│пухнастиків-${memberCount}`;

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
    updateStats
};
