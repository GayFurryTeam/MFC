const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags
} = require('discord.js');
const Logger = require('../utils/logger');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

// Duration options in milliseconds
const DURATIONS = {
    '1m': 60 * 1000,
    '5m': 5 * 60 * 1000,
    '10m': 10 * 60 * 1000,
    '30m': 30 * 60 * 1000,
    '1h': 60 * 60 * 1000,
    '6h': 6 * 60 * 60 * 1000,
    '12h': 12 * 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000,
    '3d': 3 * 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '14d': 14 * 24 * 60 * 60 * 1000,
    '28d': 28 * 24 * 60 * 60 * 1000
};

const DURATION_LABELS = {
    '1m': '1 хвилина',
    '5m': '5 хвилин',
    '10m': '10 хвилин',
    '30m': '30 хвилин',
    '1h': '1 година',
    '6h': '6 годин',
    '12h': '12 годин',
    '1d': '1 день',
    '3d': '3 дні',
    '7d': '7 днів',
    '14d': '14 днів',
    '28d': '28 днів (максимум)'
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('timeout')
        .setDescription('Видати тайм-аут учаснику')
        .addStringOption(option =>
            option.setName('member')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(true)
                .setAutocomplete(true))
        .addStringOption(option =>
            option.setName('duration')
                .setDescription('Тривалість тайм-ауту')
                .setRequired(true)
                .addChoices(
                    { name: '1 хвилина', value: '1m' },
                    { name: '5 хвилин', value: '5m' },
                    { name: '10 хвилин', value: '10m' },
                    { name: '30 хвилин', value: '30m' },
                    { name: '1 година', value: '1h' },
                    { name: '6 годин', value: '6h' },
                    { name: '12 годин', value: '12h' },
                    { name: '1 день', value: '1d' },
                    { name: '3 дні', value: '3d' },
                    { name: '7 днів', value: '7d' },
                    { name: '14 днів', value: '14d' },
                    { name: '28 днів (максимум)', value: '28d' }
                ))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Причина тайм-ауту')
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const memberInput = interaction.options.getString('member');
        const duration = interaction.options.getString('duration');
        const reason = interaction.options.getString('reason') || 'Причина не вказана';

        const member = await resolveMember(interaction.guild, memberInput);

        if (!member) {
            return interaction.reply({
                content: '❌ Учасника не знайдено на сервері.',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check if target is the invoker
        if (member.id === interaction.user.id) {
            return interaction.reply({
                content: '❌ Ви не можете видати тайм-аут собі!',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check if target is the bot
        if (member.id === interaction.client.user.id) {
            return interaction.reply({
                content: '❌ Я не можу видати тайм-аут собі!',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check hierarchy
        if (member.roles.highest.position >= interaction.member.roles.highest.position) {
            return interaction.reply({
                content: '❌ Ви не можете видати тайм-аут учаснику з такою ж або вищою роллю.',
                flags: MessageFlags.Ephemeral
            });
        }

        if (!member.moderatable) {
            return interaction.reply({
                content: '❌ Я не можу видати тайм-аут цьому учаснику (можливо, його роль вища за мою).',
                flags: MessageFlags.Ephemeral
            });
        }

        const durationMs = DURATIONS[duration];
        const durationLabel = DURATION_LABELS[duration];

        if (!durationMs) {
            return interaction.reply({
                content: '❌ Невірна тривалість тайм-ауту.',
                flags: MessageFlags.Ephemeral
            });
        }

        try {
            const user = member.user;
            const fullReason = `${reason} | Timed out by ${interaction.user.tag}`;

            await member.timeout(durationMs, fullReason);

            const expiresAt = new Date(Date.now() + durationMs);
            const expiresTimestamp = Math.floor(expiresAt.getTime() / 1000);

            await Logger.log(
                interaction.guild,
                '⏱️ Тайм-аут видано',
                `Учаснику <@${user.id}> було видано тайм-аут модератором <@${interaction.user.id}>.`,
                0xFFAA00, // Orange-Yellow
                [
                    { name: 'Учасник', value: `${user.tag} (\`${user.id}\`)`, inline: true },
                    { name: 'Модератор', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
                    { name: 'Тривалість', value: durationLabel, inline: true },
                    { name: 'Закінчиться', value: `<t:${expiresTimestamp}:F> (<t:${expiresTimestamp}:R>)`, inline: false },
                    { name: 'Причина', value: reason }
                ]
            );

            await interaction.reply({
                content: `✅ Учаснику **${user.tag}** було видано тайм-аут на **${durationLabel}**.\n` +
                    `**Закінчиться:** <t:${expiresTimestamp}:F> (<t:${expiresTimestamp}:R>)\n` +
                    `**Причина:** ${reason}`,
                flags: MessageFlags.Ephemeral
            });

        } catch (error) {
            console.error('Timeout error:', error);
            await interaction.reply({
                content: '❌ Сталася помилка при спробі видати тайм-аут.',
                flags: MessageFlags.Ephemeral
            });
        }
    }
};
