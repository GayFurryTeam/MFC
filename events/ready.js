const { Events } = require('discord.js');
const Logger = require('../utils/logger');

const activityService = require('../services/activityService');
const statsService = require('../services/statsService');

module.exports = {
    name: Events.ClientReady,
    once: true,
    async execute(client) {
        console.log(`Ready! Logged in as ${client.user.tag} (PID: ${process.pid})`);

        await activityService.init();

        // Initialize Stats Service
        statsService.init(client);
    },
};
