const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const moderationService = require('../services/moderationService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('url_blacklist')
        .setDescription('Керування чорним списком посилань')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addSubcommand(subcommand =>
            subcommand
                .setName('add')
                .setDescription('Додати посилання до чорного списку')
                .addStringOption(option =>
                    option.setName('url')
                        .setDescription('Посилання або частина URL для блокування')
                        .setRequired(true)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Видалити посилання з чорного списку')
                .addStringOption(option =>
                    option.setName('url')
                        .setDescription('Посилання для видалення')
                        .setRequired(true)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('list')
                .setDescription('Показати чорний список')),
    execute: async (interaction) => {
        const subcommand = interaction.options.getSubcommand();

        if (subcommand === 'add') {
            const url = interaction.options.getString('url');
            const success = await moderationService.addToBlacklist(url, interaction.user.tag);
            if (success) {
                await interaction.reply({ content: `Посилання \`${url}\` додано до чорного списку.`, flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: `Помилка при додаванні (можливо, вже існує).`, flags: MessageFlags.Ephemeral });
            }
        } else if (subcommand === 'remove') {
            const url = interaction.options.getString('url');
            const success = await moderationService.removeFromBlacklist(url);
            if (success) {
                await interaction.reply({ content: `Посилання \`${url}\` видалено з чорного списку.`, flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: `Посилання не знайдено в списку.`, flags: MessageFlags.Ephemeral });
            }
        } else if (subcommand === 'list') {
            const blacklist = await moderationService.getBlacklist();
            if (blacklist.length === 0) {
                await interaction.reply({ content: 'Чорний список порожній.', flags: MessageFlags.Ephemeral });
                return;
            }

            const listString = blacklist.map(entry => `• \`${entry.url}\` (додав: ${entry.added_by})`).join('\n');
            if (listString.length > 1900) {
                await interaction.reply({ content: `Чорний список:\n${listString.substring(0, 1900)}...`, flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: `Чорний список:\n${listString}`, flags: MessageFlags.Ephemeral });
            }
        }
    }
};
