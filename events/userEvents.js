const { Events } = require('discord.js');
const { checkAndAssignRole } = require('../services/tagService');
const { checkAndAssignNitroRole } = require('../services/nitroService');
const activityService = require('../services/activityService');
const twitchStreamService = require('../services/twitchStreamService');
const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction
     
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

module.exports = [
    // --- User Update (Auto-Tag only, no logging) ---
    {
        name: Events.UserUpdate,
        execute: async (oldUser, newUser) => {
            if (newUser.bot) return;

            const config = getConfig();
            const guildId = config.guildId;
            if (!guildId) return;

            try {
                const guild = newUser.client.guilds.cache.get(guildId);
                if (!guild) return;

                // --- Auto-Tag Logic ---
                const member = await guild.members.fetch(newUser.id).catch(() => null);
                if (member) {
                    const result = await checkAndAssignRole(member, newUser);

                    if (result.action === 'added') {
                        console.log(`[Auto-Tag] Added role to ${newUser.tag}`);
                    } else if (result.action === 'removed') {
                        console.log(`[Auto-Tag] Removed role from ${newUser.tag}`);
                    }

                    const nitroResult = await checkAndAssignNitroRole(member, newUser);
                    if (nitroResult.action === 'added') {
                        console.log(`[Auto-Nitro] Added role to ${newUser.tag}`);
                    } else if (nitroResult.action === 'removed') {
                        console.log(`[Auto-Nitro] Removed role from ${newUser.tag}`);
                    }
                }
            } catch (error) {
                console.error('[UserUpdate] Error processing user update:', error);
            }
        },
    },

    // --- Presence Update (activity tracking + Twitch stream announcements) ---
    {
        name: Events.PresenceUpdate,
        execute: async (oldPresence, newPresence) => {
            if (!newPresence) return;

            const user = newPresence.user || newPresence.member?.user;
            if (user?.bot) return;
            if (oldPresence?.guild?.id && oldPresence.guild.id !== newPresence.guild.id) return;

            await twitchStreamService.handlePresenceUpdate(newPresence);

            // Helper to check if a presence is effectively offline
            const isOffline = (p) => p.status === 'offline' || p.status === 'invisible' || !p.clientStatus;

            // Track activity if user is online
            if (!isOffline(newPresence)) {
                await activityService.updateActivity(newPresence.userId, user?.username || newPresence.userId);
            }
        },
    }
];
