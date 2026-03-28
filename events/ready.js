const { Events } = require('discord.js');
const Logger = require('../utils/logger');

const activityService = require('../services/activityService');
const statsService = require('../services/statsService');
const newYearService = require('../services/newYearService');
const voiceTrackingService = require('../services/voiceTrackingService');

module.exports = {
    name: Events.ClientReady,
    once: true,
    async execute(client) {
        console.log(`Ready! Logged in as ${client.user.tag} (PID: ${process.pid})`);

        await activityService.init();

        // Initialize Stats Service
        statsService.init(client);

        // Schedule New Year greeting job
        newYearService.scheduleJob(client);

        // Initialize Command Stats Table
        const db = require('../db');
        try {
            await db.query(`
                CREATE TABLE IF NOT EXISTS command_stats (
                    command_name TEXT PRIMARY KEY,
                    usage_count INTEGER DEFAULT 0,
                    last_used TIMESTAMP
                );
            `);

            // Fix for missing column if table already existed
            try {
                await db.query(`ALTER TABLE command_stats ADD COLUMN IF NOT EXISTS last_used TIMESTAMP;`);
            } catch (alterErr) {
                console.log('Column last_used likely exists or could not be added:', alterErr.message);
            }

            console.log('Command stats table initialized.');
        } catch (error) {
            console.error('Failed to initialize command stats table:', error);
        }

        // Initialize Leveling Tables (separate DB)
        const levelingDb = require('../levelingDb');
        try {
            await levelingDb.query(`
                CREATE TABLE IF NOT EXISTS user_levels (
                    user_id TEXT PRIMARY KEY,
                    xp INTEGER DEFAULT 0,
                    level INTEGER DEFAULT 0,
                    total_messages INTEGER DEFAULT 0
                );
            `);
            await levelingDb.query(`
                CREATE TABLE IF NOT EXISTS user_voice_time (
                    user_id TEXT PRIMARY KEY,
                    total_seconds INTEGER DEFAULT 0
                );
            `);
            console.log('Leveling tables initialized.');
        } catch (error) {
            console.error('Failed to initialize leveling tables:', error);
        }

        // Initialize voice tracking (resume existing sessions)
        await voiceTrackingService.init(client);
    },
};
