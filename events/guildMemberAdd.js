const { Events } = require('discord.js');
const Logger = require('../utils/logger');
const { checkAndAssignNitroRole } = require('../services/nitroService');

module.exports = {
    name: Events.GuildMemberAdd,
    execute: async (member) => {
        await Logger.log(
            member.guild,
            'Учасник приєднався',
            `<@${member.id}> (${member.user.tag}) приєднався до серверу.`,
            0x00FF00, // Green
            [
                { name: 'ID', value: member.id, inline: true },
                { name: 'Дата реєстрації', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true }
            ]
        );

        // Auto-assign Nitro role
        try {
            const result = await checkAndAssignNitroRole(member, member.user);
            if (result.action === 'added') {
                console.log(`[Auto-Nitro] Assigned role to ${member.user.tag}`);
            }
        } catch (error) {
            console.error(`[Auto-Nitro] Error for ${member.user.tag}:`, error);
        }
    },
};
