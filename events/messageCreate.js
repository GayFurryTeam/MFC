const { Events } = require('discord.js');
const { moderateMemeChannel, moderateAssociationGame } = require('../services/moderationService');

module.exports = {
    name: Events.MessageCreate,
    execute: async (message) => {
        if (message.author.bot) return;

        // Feature: Meme Channel Moderation
        const deletedMeme = await moderateMemeChannel(message);
        if (deletedMeme) return;

        // Feature: Association Game
        await moderateAssociationGame(message);
    },
};
