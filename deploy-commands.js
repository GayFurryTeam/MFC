/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

function getConfig() {
    const configPath = path.join(__dirname, 'config.json');
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

const commands = [];
const commandsPath = path.join(__dirname, 'commands');
// eslint-disable-next-line security/detect-non-literal-fs-filename
const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
    // eslint-disable-next-line security/detect-non-literal-require
    const command = require(path.join(commandsPath, file));
    commands.push(command.data.toJSON());
}

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

(async () => {
    try {
        // Extract Client ID from Token (Base64 decoded first part)
        const tokenParts = process.env.DISCORD_TOKEN.split('.');
        const clientId = Buffer.from(tokenParts[0], 'base64').toString('utf-8');

        console.log(`Started refreshing ${commands.length} application (/) commands.`);
        console.log(`Client ID: ${clientId}`);

        // 1. Delete all global commands to avoid duplicates
        // Note: This might take up to 1 hour to propagate globally, but usually instant for clearing.
        await rest.put(Routes.applicationCommands(clientId), { body: [] });
        console.log('Successfully deleted all global application commands.');

        // 2. Register Guild Commands (Instant update)
        const data = await rest.put(
            Routes.applicationGuildCommands(clientId, getConfig().guildId),
            { body: commands },
        );

        console.log(`Successfully reloaded ${data.length} application (/) commands for guild ${getConfig().guildId}.`);
    } catch (error) {
        console.error(error);
    }
})();
