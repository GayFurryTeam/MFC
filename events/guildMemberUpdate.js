const { Events } = require('discord.js');
const Logger = require('../utils/logger');

module.exports = {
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
                { channelId: '1444770285470355486' }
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
                { channelId: '1444770285470355486' }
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
                { channelId: '1444770285470355486' }
            );
        }
    },
};
