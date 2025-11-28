const { Events } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');

module.exports = {
    name: Events.UserUpdate,
    execute: async (oldUser, newUser) => {
        const guildId = process.env.GUILD_ID;
        if (!guildId) return;

        try {
            const guild = newUser.client.guilds.cache.get(guildId);
            if (!guild) return;

            // Fetch member to manage roles
            const member = await guild.members.fetch(newUser.id).catch(() => null);
            if (!member) return; // User not in this guild

            const result = await checkAndAssignRole(member, newUser);

            if (result.action === 'added') {
                console.log(`[Auto-Tag] Added role to ${newUser.tag}`);
            } else if (result.action === 'removed') {
                console.log(`[Auto-Tag] Removed role from ${newUser.tag}`);
            }
        } catch (error) {
            console.error('[Auto-Tag] Error processing user update:', error);
        }
    },
};
