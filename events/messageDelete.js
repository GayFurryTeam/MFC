const { Events, AuditLogEvent } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.MessageDelete,
    execute: async (message) => {
        if (message.partial) return; // Cannot fetch content of partial messages
        if (message.author.bot) return;

        await Logger.log(
            message.guild,
            'Повідомлення видалено',
            `Повідомлення від <@${message.author.id}> було видалено в каналі <#${message.channel.id}>.`,
            0xFF0000, // Red
            [
                { name: 'Автор', value: `${message.author.tag} (${message.author.id})`, inline: true },
                { name: 'Вміст', value: message.content || '[Вкладення/Без тексту]' }
            ]
        );
    },
};
