const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags
} = require('discord.js');
const Logger = require('../utils/logger');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('kick')
        .setDescription('Вигнати учасника з сервера')
        .addStringOption(option =>
            option.setName('member')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(true)
                .setAutocomplete(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Причина виключення')
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const memberInput = interaction.options.getString('member');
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
                content: '❌ Ви не можете вигнати себе!',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check if target is the bot
        if (member.id === interaction.client.user.id) {
            return interaction.reply({
                content: '❌ Я не можу вигнати себе!',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check hierarchy
        if (member.roles.highest.position >= interaction.member.roles.highest.position) {
            return interaction.reply({
                content: '❌ Ви не можете вигнати учасника з такою ж або вищою роллю.',
                flags: MessageFlags.Ephemeral
            });
        }

        if (!member.kickable) {
            return interaction.reply({
                content: '❌ Я не можу вигнати цього учасника (можливо, його роль вища за мою).',
                flags: MessageFlags.Ephemeral
            });
        }

        try {
            const user = member.user;
            const fullReason = `${reason} | Kicked by ${interaction.user.tag}`;

            await member.kick(fullReason);

            await Logger.log(
                interaction.guild,
                '👢 Учасника вигнано',
                `Учасник <@${user.id}> був вигнаний модератором <@${interaction.user.id}>.`,
                0xFFA500, // Orange
                [
                    { name: 'Учасник', value: `${user.tag} (\`${user.id}\`)`, inline: true },
                    { name: 'Модератор', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
                    { name: 'Причина', value: reason }
                ]
            );

            await interaction.reply({
                content: `✅ Учасника **${user.tag}** було вигнано.\n**Причина:** ${reason}`,
                flags: MessageFlags.Ephemeral
            });

        } catch (error) {
            console.error('Kick error:', error);
            await interaction.reply({
                content: '❌ Сталася помилка при спробі вигнати учасника.',
                flags: MessageFlags.Ephemeral
            });
        }
    }
};
