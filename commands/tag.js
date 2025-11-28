const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('tag')
        .setDescription('Перевіряє наявність тегу у профілі та видає роль.'),
    execute: async (interaction) => {
        // Ensure we don't double defer if already deferred (though unlikely here)
        if (!interaction.deferred && !interaction.replied) {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        }

        const member = interaction.member;

        // We pass the user from interaction.client.users.fetch to ensure we have the latest data including primaryGuild
        // But checkAndAssignRole handles fetching if needed. We can pass interaction.user but it might be partial.
        // Let's pass interaction.user and let the service fetch if needed.
        // Actually, interaction.user DOES NOT have primaryGuild. We MUST fetch the user.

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
