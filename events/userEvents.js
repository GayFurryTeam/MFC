const { Events, AttachmentBuilder } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');
const Logger = require('../utils/logger');
const activityService = require('../services/activityService');
const fs = require('fs');
const path = require('path');

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        return { features: {}, channels: {} };
    }
}

module.exports = [
    // --- User Update ---
    {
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
                        0xFFA500, // Orange
                        [
                            { name: 'Старий', value: oldUser.username, inline: true },
                            { name: 'Новий', value: newUser.username, inline: true }
                        ],
                        { channelId: getConfig().channels.userLogs }
                    );
                }

                // Global Name Change
                if (oldUser.globalName !== newUser.globalName) {
                    await Logger.log(
                        guild,
                        'Ім\'я відображення змінено',
                        `Користувач <@${newUser.id}> змінив глобальне ім'я.`,
                        0xFFA500, // Orange
                        [
                            { name: 'Старе', value: oldUser.globalName || '*Не встановлено*', inline: true },
                            { name: 'Нове', value: newUser.globalName || '*Не встановлено*', inline: true }
                        ],
                        { channelId: getConfig().channels.userLogs }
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
                        0xFFA500, // Orange
                        [
                            { name: 'Користувач', value: `${newUser.tag} (${newUser.id})` }
                        ],
                        {
                            files: [oldAttachment, newAttachment],
                            thumbnail: 'attachment://old_avatar.png',
                            image: 'attachment://new_avatar.png',
                            channelId: getConfig().channels.userLogs
                        }
                    );
                }

            } catch (error) {
                console.error('[UserUpdate] Error processing user update:', error);
            }
        },
    },

    // --- Guild Member Update ---
    {
        name: Events.GuildMemberUpdate,
        execute: async (oldMember, newMember) => {
            if (newMember.user.bot) return;

            // Role Changes
            const addedRoles = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id));
            const removedRoles = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id));

            if (addedRoles.size > 0) {
                await Logger.log(
                    newMember.guild,
                    'Ролі додано',
                    `Учаснику <@${newMember.id}> додано ролі.`,
                    0x00FF00, // Green
                    [
                        { name: 'Учасник', value: `${newMember.user.tag} (${newMember.id})` },
                        { name: 'Додані ролі', value: addedRoles.map(r => `<@&${r.id}>`).join(', ') }
                    ],
                    { channelId: getConfig().channels.userLogs }
                );
            }

            if (removedRoles.size > 0) {
                await Logger.log(
                    newMember.guild,
                    'Ролі прибрано',
                    `У учасника <@${newMember.id}> прибрано ролі.`,
                    0xFF0000, // Red
                    [
                        { name: 'Учасник', value: `${newMember.user.tag} (${newMember.id})` },
                        { name: 'Прибрані ролі', value: removedRoles.map(r => `<@&${r.id}>`).join(', ') }
                    ],
                    { channelId: getConfig().channels.userLogs }
                );
            }

            // Nickname Changes
            if (oldMember.nickname !== newMember.nickname) {
                await Logger.log(
                    newMember.guild,
                    'Нікнейм змінено',
                    `Учасник <@${newMember.id}> змінив нікнейм.`,
                    0xFFA500, // Orange
                    [
                        { name: 'Учасник', value: `${newMember.user.tag} (${newMember.id})` },
                        { name: 'Старий нікнейм', value: oldMember.nickname || '*Немає (Ім\'я користувача)*', inline: true },
                        { name: 'Новий нікнейм', value: newMember.nickname || '*Немає (Ім\'я користувача)*', inline: true }
                    ],
                    { channelId: getConfig().channels.userLogs }
                );
            }
        },
    },

    // --- Presence Update ---
    {
        name: Events.PresenceUpdate,
        execute: async (oldPresence, newPresence) => {
            if (!oldPresence || !newPresence) return;
            if (newPresence.user.bot) return;
            if (oldPresence.guild.id !== newPresence.guild.id) return;

            const oldCustom = oldPresence.activities.find(a => a.type === 4); // 4 = Custom Status
            const newCustom = newPresence.activities.find(a => a.type === 4);

            const oldState = oldCustom ? oldCustom.state : null;
            const newState = newCustom ? newCustom.state : null;

            // Helper to check if a presence is effectively offline
            const isOffline = (p) => p.status === 'offline' || p.status === 'invisible' || !p.clientStatus;

            // Ignore status changes caused by going offline/online
            if (isOffline(oldPresence) || isOffline(newPresence)) return;

            // Track activity if user is online
            if (!isOffline(newPresence)) {
                await activityService.updateActivity(newPresence.userId, newPresence.user.username);
            }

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
                    { channelId: getConfig().channels.userLogs }
                );
            }
        },
    }
];
