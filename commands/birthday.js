const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { setBirthday, removeBirthday, getUpcomingBirthdays, formatBirthdayList, MONTH_NAMES_UA } = require('../services/birthdayService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('birthday')
        .setDescription('Керування днями народження')
        .addSubcommand(subcommand =>
            subcommand
                .setName('set')
                .setDescription('Встановити свій день народження')
                .addIntegerOption(option =>
                    option.setName('day')
                        .setDescription('День (1-31)')
                        .setRequired(true)
                        .setMinValue(1)
                        .setMaxValue(31))
                .addIntegerOption(option =>
                    option.setName('month')
                        .setDescription('Місяць')
                        .setRequired(true)
                        .addChoices(
                            ...MONTH_NAMES_UA.map((name, index) => ({ name, value: index + 1 }))
                        ))
                .addIntegerOption(option =>
                    option.setName('year')
                        .setDescription('Рік (вік 13+)')
                        .setMinValue(1900)
                        .setMaxValue(new Date().getFullYear() - 13)))
        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Видалити свій день народження'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('list')
                .setDescription('Список найближчих днів народження')),
    
    async execute(interaction) {
        if (!interaction.deferred && !interaction.replied) {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        }

        const subcommand = interaction.options.getSubcommand();

        try {
            if (subcommand === 'set') {
                const day = interaction.options.getInteger('day');
                const month = interaction.options.getInteger('month');
                const year = interaction.options.getInteger('year');

                const response = await setBirthday(interaction.user.id, day, month, year);
                await interaction.editReply({ content: response, flags: MessageFlags.Ephemeral });

            } else if (subcommand === 'remove') {
                const response = await removeBirthday(interaction.user.id);
                await interaction.editReply({ content: response, flags: MessageFlags.Ephemeral });

            } else if (subcommand === 'list') {
                const birthdays = await getUpcomingBirthdays();
                const response = await formatBirthdayList(birthdays, interaction.client);
                // List might be long, but usually fine.
                // Note: formatBirthdayList fetches users, which might take a moment.
                await interaction.editReply({ content: response, flags: MessageFlags.Ephemeral }); 
                // Using ephemeral for list too? User asked for list. Maybe public?
                // Usually lists are public. But if I deferred ephemeral earlier (default often), I receive flags.
                // The deferReply above sets Ephemeral.
                // Let's keep it ephemeral for privacy unless user specified public.
                // User didn't specify. Ephemeral is safer for spam.
            }
        } catch (error) {
            console.error(error);
            // Show specific error message to user if it's one of our validation errors
            await interaction.editReply({ content: error.message || 'Сталася помилка при обробці запиту.', flags: MessageFlags.Ephemeral });
        }
    },
};
