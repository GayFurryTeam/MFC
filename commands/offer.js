const {
    SlashCommandBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder
} = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('offer')
        .setDescription('Надіслати пропозицію адміністрації сервера'),

    async execute(interaction) {
        const modal = new ModalBuilder()
            .setCustomId('offer_modal')
            .setTitle('📝 Пропозиція');

        const topicInput = new TextInputBuilder()
            .setCustomId('offer_topic')
            .setLabel('Тема пропозиції')
            .setPlaceholder('Коротко опишіть вашу пропозицію')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100);

        const descriptionInput = new TextInputBuilder()
            .setCustomId('offer_description')
            .setLabel('Детальний опис')
            .setPlaceholder('Опишіть вашу пропозицію детально...')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(2000);

        modal.addComponents(
            new ActionRowBuilder().addComponents(topicInput),
            new ActionRowBuilder().addComponents(descriptionInput)
        );

        await interaction.showModal(modal);
    }
};
