const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');

const Logger = require('../utils/logger');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Забанити учасника та видалити його повідомлення')
        .addStringOption(option =>
            option.setName('member')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(true)
                .setAutocomplete(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Причина бану')
                .setRequired(false))
        .addIntegerOption(option =>
            option.setName('delete_days')
                .setDescription('Видалити повідомлення за останні N днів (0-7)')
                .setRequired(false)
                .setMinValue(0)
                .setMaxValue(7))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const memberInput = interaction.options.getString('member');
        const reason = interaction.options.getString('reason') || 'Причина не вказана';
        const deleteDays = interaction.options.getInteger('delete_days') ?? 7;

        const member = await resolveMember(interaction.guild, memberInput);

        if (!member) {
            // Try to ban by ID even if not on server
            if (/^\d{17,19}$/.test(memberInput)) {
                try {
                    const fullReason = `${reason} | Banned by ${interaction.user.tag}`;
                    await interaction.guild.members.ban(memberInput, {
                        deleteMessageSeconds: deleteDays * 24 * 60 * 60,
                        reason: fullReason
                    });

                    await Logger.log(
                        interaction.guild,
                        '🔨 Користувача забанено',
                        `Користувач \`${memberInput}\` був забанений модератором <@${interaction.user.id}>.`,
                        "#FF0000",
                        [
                            { name: 'ID', value: `\`${memberInput}\``, inline: true },
                            { name: 'Модератор', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
                            { name: 'Причина', value: reason }
                        ]
                    );

                    return interaction.reply({
                        content: `✅ Користувача з ID \`${memberInput}\` було забанено.\n**Причина:** ${reason}`,
                        flags: MessageFlags.Ephemeral
                    });
                } catch (error) {
                    console.error('Ban by ID error:', error);
                    return interaction.reply({
                        content: '❌ Не вдалося забанити користувача за ID.',
                        flags: MessageFlags.Ephemeral
                    });
                }
            }

            return interaction.reply({
                content: '❌ Учасника не знайдено на сервері.',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check if target is the invoker
        if (member.id === interaction.user.id) {
            return interaction.reply({
                content: '❌ Ви не можете забанити себе!',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check if target is the bot
        if (member.id === interaction.client.user.id) {
            return interaction.reply({
                content: '❌ Я не можу забанити себе!',
                flags: MessageFlags.Ephemeral
            });
        }

        // Check hierarchy
        if (member.roles.highest.position >= interaction.member.roles.highest.position) {
            return interaction.reply({
                content: '❌ Ви не можете забанити учасника з такою ж або вищою роллю.',
                flags: MessageFlags.Ephemeral
            });
        }

        if (!member.bannable) {
            return interaction.reply({
                content: '❌ Я не можу забанити цього учасника (можливо, його роль вища за мою).',
                flags: MessageFlags.Ephemeral
            });
        }

        try {
            const user = member.user;
            const fullReason = `${reason} | Banned by ${interaction.user.tag}`;

            await member.ban({
                deleteMessageSeconds: deleteDays * 24 * 60 * 60,
                reason: fullReason
            });

            await Logger.log(
                interaction.guild,
                '🔨 Учасника забанено',
                `Учасник <@${user.id}> був забанений модератором <@${interaction.user.id}>.`,
                "#FF0000",
                [
                    { name: 'Учасник', value: `${user.tag} (\`${user.id}\`)`, inline: true },
                    { name: 'Модератор', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
                    { name: 'Видалено повідомлень', value: `За ${deleteDays} днів`, inline: true },
                    { name: 'Причина', value: reason }
                ]
            );

            await interaction.reply({
                content: `✅ Учасника **${user.tag}** було забанено.\n**Причина:** ${reason}`,
                flags: MessageFlags.Ephemeral
            });

        } catch (error) {
            console.error('Ban error:', error);
            await interaction.reply({
                content: '❌ Сталася помилка при спробі забанити учасника.',
                flags: MessageFlags.Ephemeral
            });
        }
    }
};
