const { Events } = require('discord.js');
const Logger = require('../utils/logger');
const fs = require('fs');
const path = require('path');

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        return { features: { inviteLogging: true } };
    }
}

module.exports = {
    name: Events.InviteDelete,
    execute: async (invite) => {
        const config = getConfig();
        if (config.features.inviteLogging === false) return;

        await Logger.log(
            invite.guild,
            'Invite Deleted',
            `Invite ${invite.code} was deleted.`,
            0xFF0000, // Red
            [
                { name: 'Code', value: invite.code, inline: true },
                { name: 'Channel', value: `<#${invite.channel.id}>`, inline: true }
            ]
        );
    },
};
