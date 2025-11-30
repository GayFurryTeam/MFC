const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.GuildRoleDelete,
    execute: async (role) => {
        await Logger.log(
            role.guild,
            'Роль видалено',
            `Роль **${role.name}** була видалена.`,
            0xFF0000, // Red
            [
                { name: 'Назва', value: role.name, inline: true },
                { name: 'ID', value: role.id, inline: true }
            ],
            { channelId: '1440728304922525728' }
        );
    },
};
