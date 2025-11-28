const { Events } = require('discord.js');
const Logger = require('../utils/logger');

const FAREWELL_MESSAGES = [
    "Прощавай, {user}! Ми будемо сумувати.",
    "{user} покинув нас. Хай щастить!",
    "О ні, {user} пішов! Сподіваємось, ти повернешся.",
    "{user} вирішив піти. До зустрічі!",
    "Бувай, {user}! Не забувай нас."
];

module.exports = {
    name: Events.GuildMemberRemove,
    execute: async (member) => {
        // Feature: Farewell Messages
        const channelId = process.env.MEMBER_COUNT_CHANNEL_ID; // Same channel as member count
        if (channelId) {
            const channel = member.guild.channels.cache.get(channelId);
            if (channel) {
                const randomMessage = FAREWELL_MESSAGES[Math.floor(Math.random() * FAREWELL_MESSAGES.length)]
                    .replace('{user}', `<@${member.id}>`);

                try {
                    await channel.send(randomMessage);
                } catch (error) {
                    console.error('Failed to send farewell message:', error);
                }
            }
        }

        // Feature: Logging
        await Logger.log(
            member.guild,
            'Учасник вийшов',
            `<@${member.id}> (${member.user.tag}) покинув сервер.`,
            0xFF0000, // Red
            [
                { name: 'ID', value: member.id, inline: true },
                { name: 'Приєднався', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true }
            ]
        );
    },
};
