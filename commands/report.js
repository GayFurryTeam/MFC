const {
    SlashCommandBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder
} = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('report')
        .setDescription('Надіслати скаргу адміністрації сервера'),

    async execute(interaction) {
        const modal = new ModalBuilder()
            .setCustomId('report_modal')
            .setTitle('🚨 Скарга');

        const typeInput = new TextInputBuilder()
            .setCustomId('report_type')
            .setLabel('Тип скарги')
            .setPlaceholder('На учасника / На контент / Інше')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100);

        const descriptionInput = new TextInputBuilder()
            .setCustomId('report_description')
            .setLabel('Детальний опис')
            .setPlaceholder('Опишіть ситуацію детально...')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(2000);

        modal.addComponents(
            new ActionRowBuilder().addComponents(typeInput),
            new ActionRowBuilder().addComponents(descriptionInput)
        );

        await interaction.showModal(modal);
    }
};
