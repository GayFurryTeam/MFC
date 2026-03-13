const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, 'config.json'); // njsscan-ignore: node_path_construction

    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

async function deployCommands() {
    const commands = [];
    const commandsPath = path.join(__dirname, 'commands'); // njsscan-ignore: node_path_construction

    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

    for (const file of commandFiles) {
        const command = require(path.join(commandsPath, file)); // njsscan-ignore: node_require_non_literal
        commands.push(command.data.toJSON());
    }

    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

    try {
        // Extract Client ID from Token (Base64 decoded first part)
        const tokenParts = process.env.DISCORD_TOKEN.split('.');
        const clientId = Buffer.from(tokenParts[0], 'base64').toString('utf-8');

        console.log(`Started refreshing ${commands.length} application (/) commands.`);
        console.log(`Client ID: ${clientId}`);

        // 1. Delete all global commands to avoid duplicates
        await rest.put(Routes.applicationCommands(clientId), { body: [] });
        console.log('Successfully deleted all global application commands.');

        // 2. Register Guild Commands (Instant update)
        const data = await rest.put(
            Routes.applicationGuildCommands(clientId, getConfig().guildId),
            { body: commands },
        );

        console.log(`Successfully reloaded ${data.length} application (/) commands for guild ${getConfig().guildId}.`);
    } catch (error) {
        console.error('[DeployCommands] Error:', error);
    }
}

// Allow running directly: node deploy-commands.js
if (require.main === module) {
    if (!process.env.DISCORD_TOKEN) {
        require('dotenv').config();
    }
    deployCommands();
}

module.exports = { deployCommands };
