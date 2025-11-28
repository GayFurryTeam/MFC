const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.ClientReady,
    once: true,
    execute(client) {
        console.log(`Ready! Logged in as ${client.user.tag} (PID: ${process.pid})`);

        // Dynamic Channel Name Feature
        const updateChannelName = async () => {
            const guildId = process.env.GUILD_ID;
            const channelId = process.env.MEMBER_COUNT_CHANNEL_ID;

            if (!guildId || !channelId) return;

            const guild = client.guilds.cache.get(guildId);
            if (!guild) return;

            const channel = guild.channels.cache.get(channelId);
            if (!channel) return;

            const memberCount = guild.memberCount;
            const newName = `🎈│учасників-${memberCount}`;

            if (channel.name !== newName) {
                try {
                    await channel.setName(newName);
                    // console.log(`Updated channel name to: ${newName}`);
                } catch (error) {
                    console.error('Failed to update channel name:', error);
                }
            }
        };

        // Run immediately and then every 15 minutes
        updateChannelName();
        setInterval(updateChannelName, 15 * 60 * 1000);
    },
};
