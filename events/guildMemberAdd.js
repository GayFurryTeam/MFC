const { Events } = require('discord.js');
const Logger = require('../utils/logger');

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
    },
};
