const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.GuildRoleUpdate,
    execute: async (oldRole, newRole) => {
        const changes = [];

        if (oldRole.name !== newRole.name) {
            changes.push({ name: 'Назва', value: `\`${oldRole.name}\` -> \`${newRole.name}\`` });
        }
        if (oldRole.hexColor !== newRole.hexColor) {
            changes.push({ name: 'Колір', value: `\`${oldRole.hexColor}\` -> \`${newRole.hexColor}\`` });
        }
        if (oldRole.hoist !== newRole.hoist) {
            changes.push({ name: 'Відображається окремо', value: `\`${oldRole.hoist ? 'Так' : 'Ні'}\` -> \`${newRole.hoist ? 'Так' : 'Ні'}\`` });
        }
        if (oldRole.mentionable !== newRole.mentionable) {
            changes.push({ name: 'Можна згадувати', value: `\`${oldRole.mentionable ? 'Так' : 'Ні'}\` -> \`${newRole.mentionable ? 'Так' : 'Ні'}\`` });
        }

        // Check permissions changes if needed, but keeping it simple for now as permissions are complex bitfields

        if (changes.length > 0) {
            await Logger.log(
                newRole.guild,
                'Роль оновлено',
                `Роль <@&${newRole.id}> була оновлена.`,
                0xFFA500, // Orange
                changes,
                { channelId: '1440728304922525728' }
            );
        }
    },
};
