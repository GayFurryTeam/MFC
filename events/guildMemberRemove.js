/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const { Events } = require('discord.js');
const Logger = require('../utils/logger');
const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, '../config.json');
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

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
        const config = getConfig();
        // Feature: Farewell Messages
        const channelId = config.channels?.memberCount;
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
