const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.MessageUpdate,
    execute: async (oldMessage, newMessage) => {
        if (oldMessage.partial || newMessage.partial) return;
        if (newMessage.author.bot) return;
        if (oldMessage.content === newMessage.content) return; // Ignore non-content updates (e.g. embeds)

        await Logger.log(
            newMessage.guild,
            'Повідомлення відредаговано',
            `Повідомлення від <@${newMessage.author.id}> було змінено в каналі <#${newMessage.channel.id}>.`,
            0xFFA500, // Orange
            [
                { name: 'Автор', value: `${newMessage.author.tag} (${newMessage.author.id})`, inline: true },
                { name: 'Було', value: oldMessage.content || '[Пусто]' },
                { name: 'Стало', value: newMessage.content || '[Пусто]' }
            ]
        );
    },
};
