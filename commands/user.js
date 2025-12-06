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

function formatDate(date) {
    return `<t:${Math.floor(date.getTime() / 1000)}:F> (<t:${Math.floor(date.getTime() / 1000)}:R>)`;
}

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
            headers: {
                'Authorization': `Bot ${client.token}`
            }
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
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const userInput = interaction.options.getString('user');

        let member;
        if (userInput) {
            member = await resolveMember(interaction.guild, userInput);
            if (!member) {
                return interaction.reply({
                    content: '❌ Учасника не знайдено.',
                    flags: MessageFlags.Ephemeral
                });
            }
        } else {
            member = interaction.member;
        }

        const user = member.user;

        // Fetch user with clan info via API
        const apiUser = await fetchUserWithClan(interaction.client, user.id);
        const clan = apiUser?.clan || null;

        // Build compact embed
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

        // Add clan tag if exists
        if (clan && clan.tag) {
            embed.addFields({ name: '🏷️ Тег', value: clan.tag, inline: true });
        }

        // Add status if available
        if (member.presence) {
            const status = member.presence.status;
            embed.addFields({
                name: '🎮 Статус',
                value: `${getStatusEmoji(status)} ${status.charAt(0).toUpperCase() + status.slice(1)}`,
                inline: true
            });
        }

        // Add top role
        if (member.roles.highest.id !== interaction.guild.id) {
            embed.addFields({ name: '👑 Найвища роль', value: `${member.roles.highest}`, inline: true });
        }

        // Button for full view
        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId(`userinfo_full_${user.id}`)
                    .setLabel('Повний огляд')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('📋')
            );

        await interaction.reply({
            embeds: [embed],
            components: [row]
        });
    }
};
