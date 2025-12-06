const { Events, MessageFlags } = require('discord.js');

module.exports = {
    name: Events.InteractionCreate,
    execute: async (interaction) => {
        // Handle Autocomplete
        if (interaction.isAutocomplete()) {
            const command = interaction.client.commands.get(interaction.commandName);
            if (command?.autocomplete) {
                try {
                    await command.autocomplete(interaction);
                } catch (error) {
                    console.error(`Autocomplete error for ${interaction.commandName}:`, error);
                }
            }
            return;
        }

        if (!interaction.isChatInputCommand()) return;

        if (interaction.channelId !== '1312602926329368626') {
            return interaction.reply({
                content: 'Команди можна використовувати лише в спеціальному каналі (<#1312602926329368626>)!',
                flags: MessageFlags.Ephemeral
            });
        }

        const command = interaction.client.commands.get(interaction.commandName);

        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }

        try {
            // Track Usage
            const db = require('../db');
            const cmdName = interaction.commandName;

            // 1. Update DB (All-time)
            try {
                await db.query(`
                    INSERT INTO command_stats (command_name, usage_count, last_used)
                    VALUES ($1, 1, NOW())
                    ON CONFLICT (command_name)
                    DO UPDATE SET usage_count = command_stats.usage_count + 1, last_used = NOW();
                `, [cmdName]);
            } catch (err) {
                console.error('Failed to update command stats in DB:', err);
            }

            // 2. Update Session Stats
            const currentSession = interaction.client.commandStats.get(cmdName) || 0;
            interaction.client.commandStats.set(cmdName, currentSession + 1);

            await command.execute(interaction);
        } catch (error) {
            console.error(`Error executing ${interaction.commandName}`);
            console.error(error);
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content: 'There was an error while executing this command!', flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: 'There was an error while executing this command!', flags: MessageFlags.Ephemeral });
            }
        }
    },
};
