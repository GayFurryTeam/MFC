const { Events } = require('discord.js');
const activityService = require('../services/activityService');

module.exports = {
    name: Events.VoiceStateUpdate,
    execute: async (oldState, newState) => {
        const member = newState.member;
        if (!member || member.user.bot) return;

        // If user joined or moved channel (newState.channelId is not null)
        if (newState.channelId) {
            await activityService.updateActivity(member.id, member.user.username);
        }
    },
};
