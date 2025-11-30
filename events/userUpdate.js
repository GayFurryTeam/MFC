const { Events, AttachmentBuilder } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');
const Logger = require('../utils/logger');

module.exports = {
    name: Events.UserUpdate,
    execute: async (oldUser, newUser) => {
        if (newUser.bot) return;

        const guildId = process.env.GUILD_ID;
        if (!guildId) return;

        try {
            const guild = newUser.client.guilds.cache.get(guildId);
            if (!guild) return;

            // --- Auto-Tag Logic ---
            // Fetch member to manage roles
            const member = await guild.members.fetch(newUser.id).catch(() => null);
            if (member) {
                const result = await checkAndAssignRole(member, newUser);

                if (result.action === 'added') {
                    console.log(`[Auto-Tag] Added role to ${newUser.tag}`);
                } else if (result.action === 'removed') {
                    console.log(`[Auto-Tag] Removed role from ${newUser.tag}`);
                }
            }

            // --- Logging Logic ---

            // Username Change
            if (oldUser.username !== newUser.username) {
                await Logger.log(
                    guild,
                    'Юзернейм змінено',
                    `Користувач <@${newUser.id}> змінив юзернейм.`,
                    0xFFA500,
                    [
                        { name: 'Старий', value: oldUser.username, inline: true },
                        { name: 'Новий', value: newUser.username, inline: true }
                    ],
                    { channelId: '1444770285470355486' }
                );
            }

            // Global Name Change
            if (oldUser.globalName !== newUser.globalName) {
                await Logger.log(
                    guild,
                    'Ім\'я відображення змінено',
                    `Користувач <@${newUser.id}> змінив глобальне ім'я.`,
                    0xFFA500,
                    [
                        { name: 'Старе', value: oldUser.globalName || '*Не встановлено*', inline: true },
                        { name: 'Нове', value: newUser.globalName || '*Не встановлено*', inline: true }
                    ],
                    { channelId: '1444770285470355486' }
                );
            }

            // Avatar Change
            if (oldUser.avatar !== newUser.avatar) {
                const oldAvatarUrl = oldUser.displayAvatarURL({ extension: 'png', size: 1024 });
                const newAvatarUrl = newUser.displayAvatarURL({ extension: 'png', size: 1024 });

                const oldAttachment = new AttachmentBuilder(oldAvatarUrl, { name: 'old_avatar.png' });
                const newAttachment = new AttachmentBuilder(newAvatarUrl, { name: 'new_avatar.png' });

                await Logger.log(
                    guild,
                    'Аватар змінено',
                    `Користувач <@${newUser.id}> змінив аватар.`,
                    0xFFA500,
                    [
                        { name: 'Користувач', value: `${newUser.tag} (${newUser.id})` }
                    ],
                    {
                        files: [oldAttachment, newAttachment],
                        thumbnail: 'attachment://old_avatar.png',
                        image: 'attachment://new_avatar.png',
                        channelId: '1444770285470355486'
                    }
                );
            }

        } catch (error) {
            console.error('[UserUpdate] Error processing user update:', error);
        }
    },
};
