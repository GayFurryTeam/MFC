const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle,
    ActionRowBuilder,
    EmbedBuilder
} = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');
const { searchCachedUsers, fetchUserById, cacheUser, getUserAvatarURL } = require('../utils/userCache');

function formatDateShort(date) {
    return `<t:${Math.floor(date.getTime() / 1000)}:R>`;
}

function getStatusEmoji(status) {
    switch (status) {
        case 'online': return '🟢';
        case 'idle': return '🌙';
        case 'dnd': return '🔴';
        default: return '⚫';
    }
}

// Fetch user data with clan info via Discord API
async function fetchUserWithClan(client, userId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/users/${userId}`, {
            headers: { 'Authorization': `Bot ${client.token}` }
        });
        if (response.ok) {
            return await response.json();
        }
    } catch (error) {
        console.error('Failed to fetch user with clan:', error);
    }
    return null;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('user')
        .setDescription('Отримати інформацію про користувача')
        .addStringOption(option =>
            option.setName('user')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(false)
                .setAutocomplete(true)),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();

        // Get server members first
        const memberChoices = await getMemberAutocomplete(interaction.guild, focusedValue);

        // Search cached users (who left the server)
        const cachedUsers = searchCachedUsers(focusedValue);
        const cachedChoices = cachedUsers
            .filter(u => !memberChoices.some(m => m.value === u.id)) // Exclude current members
            .slice(0, 10)
            .map(user => ({
                name: `👻 ${user.globalName || user.username} (покинув сервер)`,
                value: user.id
            }));

        // Combine choices
        const allChoices = [...memberChoices, ...cachedChoices].slice(0, 25);

        await interaction.respond(allChoices);
    },

    async execute(interaction) {
        const userInput = interaction.options.getString('user');

        let member = null;
        let userData = null;
        let isFromCache = false;

        if (userInput) {
            // First try to find as guild member
            member = await resolveMember(interaction.guild, userInput);

            if (!member) {
                // Try to find in cache or API by ID
                if (userInput.match(/^\d{17,19}$/)) {
                    userData = await fetchUserById(interaction.client, userInput);
                    if (userData) {
                        isFromCache = userData.fromCache || false;
                    }
                }

                if (!userData) {
                    return interaction.reply({
                        content: '❌ Користувача не знайдено.',
                        flags: MessageFlags.Ephemeral
                    });
                }
            }
        } else {
            member = interaction.member;
        }

        // If we have a guild member
        if (member) {
            const user = member.user;

            // Cache the user for future lookups
            cacheUser({
                id: user.id,
                username: user.username,
                globalName: user.globalName,
                discriminator: user.discriminator,
                avatar: user.avatar,
                banner: null, // We don't have banner from member
                bot: user.bot
            });

            // Fetch clan info
            const apiUser = await fetchUserWithClan(interaction.client, user.id);
            const clan = apiUser?.clan || null;

            // Build compact embed for server member
            const embed = new EmbedBuilder()
                .setColor(member.displayColor || 0x5865F2)
                .setAuthor({
                    name: user.globalName || user.username,
                    iconURL: user.displayAvatarURL({ size: 64 })
                })
                .setThumbnail(member.displayAvatarURL({ size: 128 }))
                .addFields(
                    { name: '👤 Юзернейм', value: user.username, inline: true },
                    { name: '🆔 ID', value: `\`${user.id}\``, inline: true },
                    { name: '📅 Приєднався', value: formatDateShort(member.joinedAt), inline: true }
                );

            if (clan && clan.tag) {
                embed.addFields({ name: '🏷️ Тег', value: clan.tag, inline: true });
            }

            if (member.presence) {
                const status = member.presence.status;
                embed.addFields({
                    name: '🎮 Статус',
                    value: `${getStatusEmoji(status)} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
                    inline: true
                });
            }

            if (member.roles.highest.id !== interaction.guild.id) {
                embed.addFields({ name: '👑 Найвища роль', value: `${member.roles.highest}`, inline: true });
            }

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`userinfo_full_${user.id}`)
                    .setLabel('Повний огляд')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('📋')
            );

            await interaction.reply({
                embeds: [embed],
                components: [row],
                flags: MessageFlags.Ephemeral
            });
        } else {
            // User not on server - show cached/API data
            const embed = new EmbedBuilder()
                .setColor(userData.accentColor || 0x95A5A6)
                .setAuthor({
                    name: `👻 ${userData.globalName || userData.username}`,
                    iconURL: getUserAvatarURL(userData, 64)
                })
                .setThumbnail(getUserAvatarURL(userData, 128))
                .setDescription(isFromCache ? '*Дані з кешу - користувач покинув сервер*' : '*Користувач не на сервері*')
                .addFields(
                    { name: '👤 Юзернейм', value: userData.username, inline: true },
                    { name: '🆔 ID', value: `\`${userData.id}\``, inline: true },
                    { name: '🤖 Бот', value: userData.bot ? 'Так' : 'Ні', inline: true }
                );

            if (userData.globalName) {
                embed.addFields({ name: '🌐 Глобальне ім\'я', value: userData.globalName, inline: true });
            }

            if (userData.clan && userData.clan.tag) {
                embed.addFields({ name: '🏷️ Тег', value: userData.clan.tag, inline: true });
            }

            if (userData.cachedAt) {
                embed.setFooter({ text: `Кешовано: ${new Date(userData.cachedAt).toLocaleString('uk-UA')}` });
            }

            await interaction.reply({
                embeds: [embed],
                flags: MessageFlags.Ephemeral
            });
        }
    }
};
