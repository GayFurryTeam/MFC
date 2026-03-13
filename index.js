const { Client, GatewayIntentBits, Collection, Partials } = require('discord.js');
const { Player } = require('discord-player');
const {
    YouTubeExtractor,
    SpotifyExtractor,
    SoundCloudExtractor,
    AppleMusicExtractor,
    VimeoExtractor,
    ReverbnationExtractor,
    AttachmentExtractor
} = require('@discord-player/extractor');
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

// Initialize discord-player with stereo audio
const player = new Player(client, {
    ytdlOptions: {
        quality: 'highestaudio',
        highWaterMark: 1 << 25
    }
});

// Register extractors individually
(async () => {
    try {
        await player.extractors.register(YouTubeExtractor, {});
        await player.extractors.register(SpotifyExtractor, {});
        await player.extractors.register(SoundCloudExtractor, {});
        await player.extractors.register(AppleMusicExtractor, {});
        await player.extractors.register(VimeoExtractor, {});
        await player.extractors.register(ReverbnationExtractor, {});
        await player.extractors.register(AttachmentExtractor, {});
        console.log('[Player] Extractors registered:', player.extractors.store.map(e => e.identifier).join(', '));
    } catch (err) {
        console.error('[Player] Failed to register extractors:', err);
    }
})();

client.player = player;
client.commands = new Collection();
client.commandStats = new Collection(); // Session stats
client.startTime = Date.now();

// Load Events
const eventsPath = path.join(__dirname, 'events'); // njsscan-ignore: node_path_construction

if (fs.existsSync(eventsPath)) {

    const eventFiles = fs.readdirSync(eventsPath).filter(file => file.endsWith('.js'));
    for (const file of eventFiles) {
        const filePath = path.join(eventsPath, file);

        const event = require(filePath); // njsscan-ignore: node_require_non_literal

        const registerEvent = (e) => {
            if (e.isPlayerEvent) {
                player.events.on(e.event, (...args) => e.execute(...args));
            } else if (e.once) {
                client.once(e.name, (...args) => e.execute(...args));
            } else {
                client.on(e.name, (...args) => e.execute(...args));
            }
        };

        if (Array.isArray(event)) {
            for (const e of event) {
                registerEvent(e);
            }
        } else {
            registerEvent(event);
        }
    }
}

// Load Commands
const commandsPath = path.join(__dirname, 'commands'); // njsscan-ignore: node_path_construction

if (fs.existsSync(commandsPath)) {

    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));
    for (const file of commandFiles) {
        const filePath = path.join(commandsPath, file);

        const command = require(filePath); // njsscan-ignore: node_require_non_literal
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

// Birthday Scheduler
const { getBirthdaysForDate, calculateAge } = require('./services/birthdayService');
const { initMarriageTable } = require('./services/marriageService');
const config = require('./config.json');

// Initialize marriage table
initMarriageTable();

// Check every hour
setInterval(async () => {
    const now = new Date();
    // Check if it's 10:00 AM (server time, assumed local or adjusted as needed)
    // Note: this simple check might fire multiple times in the 10th hour if we don't track state,
    // but setInterval ensures it runs once per interval. If interval is 1 hour, it runs once.
    // However, to be safe and accurate:
    if (now.getHours() === 10) {
        // To prevent double sending if the bot restarts or interval drifts, 
        // a real implementation would check a DB or file for "last sent date".
        // For simplicity here, we assume the bot stays up and the interval is roughly 1 hour (less than 1 hour might double send).
        // Better: check if we haven't sent yet for THIS day. 
        // But for this MVP without extra state storage, let's just run it.
        // IMPROVEMENT: Use a robust cron lib or track `lastRunDate`.
        // Let's rely on exact minute check? No, interval might miss it.
        // Let's rely on a global variable for "last sent day" in memory.
    }
}, 60 * 60 * 1000);

let lastCheckedDate = null;

async function dispatchBirthdayMessages(channel, birthdays) {
    for (const b of birthdays) {
        let message = `🎉 З Днем Народження, <@${b.user_id}>! 🎂`;
        if (b.year) {
            const age = calculateAge(b.year);
            if (age) {
                message += ` Тобі виповнюється **${age}**!`;
            }
        }
        message += ` Бажаємо щастя, здоров'я та успіхів у всьому! 🥳`;
        await channel.send(message);
    }
}

async function checkAndSendBirthdays(now, todayStr) {
    if (now.getHours() !== 10 || now.getMinutes() !== 0 || lastCheckedDate === todayStr) return;

    lastCheckedDate = todayStr;

    try {
        console.log('[Birthday] Checking for birthdays...');
        const day = now.getDate();
        const month = now.getMonth() + 1;
        const birthdays = await getBirthdaysForDate(day, month);

        if (birthdays.length === 0) return;

        const channelId = config.channels.birthday || config.channels.commandsAllowed;
        const channel = await client.channels.fetch(channelId);

        if (!channel) {
            console.error('[Birthday] Channel not found for notifications.');
            return;
        }

        await dispatchBirthdayMessages(channel, birthdays);
    } catch (err) {
        console.error('[Birthday] Error processing notifications:', err);
    }
}

// Run check every minute to be precise about 10:00:00
setInterval(async () => {
    const now = new Date();
    await checkAndSendBirthdays(now, now.toDateString());
}, 60 * 1000); // Check every minute

client.login(process.env.DISCORD_TOKEN);
