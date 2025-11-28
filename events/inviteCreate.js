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
    name: Events.InviteCreate,
    execute: async (invite) => {
        const config = getConfig();
        if (config.features.inviteLogging === false) return;

        await Logger.log(
            invite.guild,
            'Invite Created',
            `Invite created by ${invite.inviter?.tag || 'Unknown'}`,
            0x00FF00, // Green
            [
                { name: 'Code', value: invite.code, inline: true },
                { name: 'Channel', value: `<#${invite.channel.id}>`, inline: true },
                { name: 'Expires At', value: invite.expiresAt ? `<t:${Math.floor(invite.expiresAt.getTime() / 1000)}:R>` : 'Never', inline: true },
                { name: 'Max Uses', value: invite.maxUses > 0 ? `${invite.maxUses}` : 'Infinite', inline: true }
            ]
        );
    },
};
