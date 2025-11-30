const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.PresenceUpdate,
    execute: async (oldPresence, newPresence) => {
        if (!oldPresence || !newPresence) return;
        if (newPresence.user.bot) return;
        if (oldPresence.guild.id !== newPresence.guild.id) return;

        const oldCustom = oldPresence.activities.find(a => a.type === 4); // 4 = Custom Status
        const newCustom = newPresence.activities.find(a => a.type === 4);

        const oldState = oldCustom ? oldCustom.state : null;
        const newState = newCustom ? newCustom.state : null;

        if (oldState !== newState) {
            await Logger.log(
                newPresence.guild,
                'Статус змінено',
                `Користувач <@${newPresence.userId}> оновив статус.`,
                0xFFA500, // Orange
                [
                    { name: 'Старий статус', value: oldState || '*Пусто*', inline: true },
                    { name: 'Новий статус', value: newState || '*Пусто*', inline: true }
                ],
                { channelId: '1444770285470355486' }
            );
        }
    },
};
