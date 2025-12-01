const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');

const Logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Банить учасника та видаляє його повідомлення.')
        .addUserOption(option =>
            option.setName('target')
                .setDescription('Учасник, якого треба забанити')
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
    execute: async (interaction) => {
        const targetUser = interaction.options.getUser('target');
        const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);

        if (!targetMember) {
            return interaction.reply({ content: 'Учасника не знайдено на сервері.', flags: MessageFlags.Ephemeral });
        }

        if (!targetMember.bannable) {
            return interaction.reply({ content: 'Я не можу забанити цього учасника (можливо, його роль вища за мою).', flags: MessageFlags.Ephemeral });
        }

        try {
            const reason = `Banned by ${interaction.user.tag}`;
            await targetMember.ban({ deleteMessageSeconds: 7 * 24 * 60 * 60, reason: reason });

            await Logger.log(
                interaction.guild,
                'Учасника забанено',
                `Учасник <@${targetUser.id}> був забанений модератором <@${interaction.user.id}>.`,
                0xFF0000, // Red
                [
                    { name: 'Учасник', value: `${targetUser.tag} (${targetUser.id})`, inline: true },
                    { name: 'Модератор', value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: true },
                    { name: 'Причина', value: reason }
                ]
            );

            await interaction.reply({ content: `Учасника ${targetUser.tag} було забанено, а його повідомлення видалено.`, ephemeral: false });
        } catch (error) {
            console.error(error);
            await interaction.reply({ content: 'Сталася помилка при спробі забанити учасника.', flags: MessageFlags.Ephemeral });
        }
    },
};
