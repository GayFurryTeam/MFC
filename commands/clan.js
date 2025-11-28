const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('clan')
        .setDescription('Перевіряє наявність тегу у профілі та видає роль (аліас для /tag).'),
    execute: async (interaction) => {
        // Ensure we don't double defer if already deferred (though unlikely here)
        if (!interaction.deferred && !interaction.replied) {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        }

        const member = interaction.member;

        const user = await interaction.client.users.fetch(member.id, { force: true });
        console.log(`[DEBUG] User: ${user.tag}`);
        console.log(`[DEBUG] Primary Guild:`, user.primaryGuild);

        const result = await checkAndAssignRole(member, user);

        if (result.message) {
            await interaction.editReply({ content: result.message });
        } else {
            await interaction.editReply({ content: 'Сталася невідома помилка.' });
        }
    },
};
