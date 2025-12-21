const { Client, GatewayIntentBits, Collection, Partials } = require('discord.js');
const fs = require('fs');
const path = require('path');

// Only load .env file for local development
// In Coolify, environment variables are already set
if (!process.env.DISCORD_TOKEN) {
    require('dotenv').config();
}
const db = require('./db');
const { saveCache: saveUserCache } = require('./utils/userCache');
const { saveCache: saveServerCache } = require('./utils/serverCache');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences, // Needed for role by tag if checking activities
        GatewayIntentBits.GuildVoiceStates
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

client.commands = new Collection();
client.commandStats = new Collection(); // Session stats
client.startTime = Date.now();

// Load Events
const eventsPath = path.join(__dirname, 'events');
if (fs.existsSync(eventsPath)) {
    const eventFiles = fs.readdirSync(eventsPath).filter(file => file.endsWith('.js'));
    for (const file of eventFiles) {
        const filePath = path.join(eventsPath, file);
        const event = require(filePath);

        if (Array.isArray(event)) {
            for (const e of event) {
                if (e.once) {
                    client.once(e.name, (...args) => e.execute(...args));
                } else {
                    client.on(e.name, (...args) => e.execute(...args));
                }
            }
        } else {
            if (event.once) {
                client.once(event.name, (...args) => event.execute(...args));
            } else {
                client.on(event.name, (...args) => event.execute(...args));
            }
        }
    }
}

// Load Commands
const commandsPath = path.join(__dirname, 'commands');
if (fs.existsSync(commandsPath)) {
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));
    for (const file of commandFiles) {
        const filePath = path.join(commandsPath, file);
        const command = require(filePath);
        if ('data' in command && 'execute' in command) {
            client.commands.set(command.data.name, command);
        } else {
            console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
        }
    }
}

// Global Error Handler
client.on('error', error => {
    console.error('[Global Error]', error);
});

process.on('unhandledRejection', error => {
    console.error('[Unhandled Rejection]', error);
});

// Graceful Shutdown
async function gracefulShutdown(signal) {
    console.log(`\n[${signal}] Shutting down gracefully...`);

    try {
        // Save caches before exit
        console.log('Saving caches...');
        await saveUserCache();
        await saveServerCache();
        console.log('Caches saved.');

        // Close database pool
        await db.closePool();

        // Destroy Discord client
        client.destroy();
        console.log('Bot shutdown complete.');

        process.exit(0);
    } catch (error) {
        console.error('Error during shutdown:', error);
        process.exit(1);
    }
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

client.login(process.env.DISCORD_TOKEN);
