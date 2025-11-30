const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.GuildRoleCreate,
    execute: async (role) => {
        await Logger.log(
            role.guild,
            'Роль створено',
            `Нова роль **${role.name}** була створена.`,
            0x00FF00, // Green
            [
                { name: 'Назва', value: role.name, inline: true },
                { name: 'ID', value: role.id, inline: true },
                { name: 'Колір', value: role.hexColor, inline: true },
                { name: 'Hoist', value: role.hoist ? 'Так' : 'Ні', inline: true },
                { name: 'Mentionable', value: role.mentionable ? 'Так' : 'Ні', inline: true }
            ],
            { channelId: '1440728304922525728' }
        );
    },
};
