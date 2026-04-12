const { Events } = require('discord.js');
const Logger = require('../utils/logger');
const fs = require('fs');
const path = require('path');
const { moderateMemeChannel, moderateAssociationGame, moderateEditedMessage, init: initModeration } = require('../services/moderationService');
const countingService = require('../services/countingService');
const activityService = require('../services/activityService');
const boosterRolesService = require('../services/boosterRolesService');
const { checkAndAssignNitroRole, startNitroRoleSweep } = require('../services/nitroService');
const newYearService = require('../services/newYearService');
const levelingService = require('../services/levelingService');
const voiceTrackingService = require('../services/voiceTrackingService');

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction

        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        return { features: { inviteLogging: true } };
    }
}

async function fetchDeletionExecutor(message) {
    try {
        const auditLogs = await message.guild.fetchAuditLogs({
            limit: 1,
            type: 72, // AuditLogEvent.MessageDelete
        });
        const deletionLog = auditLogs.entries.first();

        if (deletionLog &&
            deletionLog.target.id === message.author.id &&
            deletionLog.extra.channel.id === message.channel.id &&
            (Date.now() - deletionLog.createdTimestamp) < 5000) {
            return deletionLog.executor;
        }
    } catch (error) {
        console.error('Error fetching audit logs:', error);
    }
    return null;
}

module.exports = [
    // --- Invites ---
    {
        name: Events.ClientReady,
        once: true,
        execute: async (client) => {
            await initModeration();
            await boosterRolesService.init(client);
            await startNitroRoleSweep(client);
        }
    },
    {
        name: Events.InviteCreate,
        execute: async (invite) => {
            const config = getConfig();
            if (config.features.inviteLogging === false) return;

            await Logger.log(
                invite.guild,
                'Invite Created',
                `Invite created by ${invite.inviter?.tag || 'Unknown'}`,
                "#00FF00", // Green
                [
                    { name: 'Code', value: invite.code, inline: true },
                    { name: 'Channel', value: `<#${invite.channel.id}>`, inline: true },
                    { name: 'Expires At', value: invite.expiresAt ? `<t:${Math.floor(invite.expiresAt.getTime() / 1000)}:R>` : 'Never', inline: true },
                    { name: 'Max Uses', value: invite.maxUses > 0 ? `${invite.maxUses}` : 'Infinite', inline: true }
                ]
            );
        },
    },
    {
        name: Events.InviteDelete,
        execute: async (invite) => {
            const config = getConfig();
            if (config.features.inviteLogging === false) return;

            await Logger.log(
                invite.guild,
                'Invite Deleted',
                `Invite ${invite.code} was deleted.`,
                "#FF0000", // Red
                [
                    { name: 'Code', value: invite.code, inline: true },
                    { name: 'Channel', value: `<#${invite.channel.id}>`, inline: true }
                ]
            );
        },
    },

    // --- Messages ---
    {
        name: Events.MessageCreate,
        execute: async (message) => {
            console.log('[MessageCreate] Received message from:', message.author.tag, 'in channel:', message.channel.id);
            if (message.author.bot) return;

            await activityService.updateActivity(message.author.id, message.author.username);
            await newYearService.trackActivity(message.member);

            // Feature: Leveling XP
            await levelingService.addXp(message.author.id, message.content, message.channel, message.member);

            const config = getConfig();

            // Feature: Meme Channel Moderation
            const deletedMeme = await moderateMemeChannel(message);
            if (deletedMeme) return;

            // Feature: Association Game
            await moderateAssociationGame(message);

            // Feature: Counting Game
            if (message.channel.id === config.channels?.countingChannelId) {
                await countingService.handleMessage(message);
            }
        },
    },
    {
        name: Events.MessageDelete,
        execute: async (message) => {
            if (message.partial) return; // Cannot fetch content of partial messages
            if (message.author.bot) return;

            const executor = await fetchDeletionExecutor(message);
            const executorText = executor ? `${executor.tag} (<@${executor.id}>)` : 'Невідомо / Автор';

            await Logger.log(
                message.guild,
                'Повідомлення видалено',
                `Повідомлення від <@${message.author.id}> було видалено в каналі <#${message.channel.id}>.`,
                "#FF0000", // Red
                [
                    { name: 'Автор', value: `${message.author.tag} (${message.author.id})`, inline: true },
                    { name: 'Модератор', value: executorText, inline: true },
                    { name: 'Вміст', value: message.content || '[Вкладення/Без тексту]' }
                ]
            );
        },
    },
    {
        name: Events.MessageUpdate,
        execute: async (oldMessage, newMessage) => {
            if (oldMessage.partial || newMessage.partial) return;
            if (newMessage.author.bot) return;

            // Feature: Link Moderation on Edit
            const deleted = await moderateEditedMessage(newMessage);
            if (deleted) return;

            if (oldMessage.content === newMessage.content) return; // Ignore non-content updates (e.g. embeds)

            await Logger.log(
                newMessage.guild,
                'Повідомлення відредаговано',
                `Повідомлення від <@${newMessage.author.id}> було змінено в каналі <#${newMessage.channel.id}>.`,
                "#FFA500", // Orange
                [
                    { name: 'Автор', value: `${newMessage.author.tag} (${newMessage.author.id})`, inline: true },
                    { name: 'Канал', value: `<#${newMessage.channel.id}> (${newMessage.channel.id})`, inline: true },
                    { name: 'Було', value: oldMessage.content || '[Пусто]' },
                    { name: 'Стало', value: newMessage.content || '[Пусто]' }
                ]
            );
        },
    },

    // --- Roles ---
    {
        name: Events.GuildRoleCreate,
        execute: async (role) => {
            await Logger.log(
                role.guild,
                'Роль створено',
                `Нова роль **${role.name}** була створена.`,
                "#00FF00", // Green
                [
                    { name: 'Назва', value: role.name, inline: true },
                    { name: 'ID', value: role.id, inline: true },
                    { name: 'Колір', value: role.hexColor, inline: true },
                    { name: 'Hoist', value: role.hoist ? 'Так' : 'Ні', inline: true },
                    { name: 'Mentionable', value: role.mentionable ? 'Так' : 'Ні', inline: true }
                ],
                { channelId: getConfig().channels.serverLogs }
            );
        },
    },
    {
        name: Events.GuildRoleDelete,
        execute: async (role) => {
            await Logger.log(
                role.guild,
                'Роль видалено',
                `Роль **${role.name}** була видалена.`,
                "#FF0000", // Red
                [
                    { name: 'Назва', value: role.name, inline: true },
                    { name: 'ID', value: role.id, inline: true }
                ],
                { channelId: getConfig().channels.serverLogs }
            );
        },
    },
    {
        name: Events.GuildRoleUpdate,
        execute: async (oldRole, newRole) => {
            const changes = [];

            if (oldRole.name !== newRole.name) {
                changes.push({ name: 'Назва', value: `\`${oldRole.name}\` -> \`${newRole.name}\`` });
            }
            if (oldRole.hexColor !== newRole.hexColor) {
                changes.push({ name: 'Колір', value: `\`${oldRole.hexColor}\` -> \`${newRole.hexColor}\`` });
            }
            if (oldRole.hoist !== newRole.hoist) {
                changes.push({ name: 'Відображається окремо', value: `\`${oldRole.hoist ? 'Так' : 'Ні'}\` -> \`${newRole.hoist ? 'Так' : 'Ні'}\`` });
            }
            if (oldRole.mentionable !== newRole.mentionable) {
                changes.push({ name: 'Можна згадувати', value: `\`${oldRole.mentionable ? 'Так' : 'Ні'}\` -> \`${newRole.mentionable ? 'Так' : 'Ні'}\`` });
            }

            if (changes.length > 0) {
                await Logger.log(
                    newRole.guild,
                    'Роль оновлено',
                    `Роль <@&${newRole.id}> була оновлена.`,
                    "#FFA500", // Orange
                    changes,
                    { channelId: getConfig().channels.serverLogs }
                );
            }
        },
    },

    // --- Member Join Ghost Ping ---
    {
        name: Events.GuildMemberAdd,
        execute: async (member) => {
            const config = getConfig();
            if (config.features.ghostPing === false) return;

            const ghostPingChannels = config.ghostPingChannels || [];
            if (ghostPingChannels.length === 0) return;

            for (const channelId of ghostPingChannels) {
                try {
                    const channel = member.guild.channels.cache.get(channelId);
                    if (!channel) {
                        console.warn(`[GhostPing] Channel ${channelId} not found.`);
                        continue;
                    }

                    // Send ping and immediately delete
                    const pingMessage = await channel.send(`<@${member.id}>`);
                    await pingMessage.delete();
                } catch (error) {
                    console.error(`[GhostPing] Error in channel ${channelId}:`, error);
                }
            }
        },
    },

    // --- Member Update ---
    {
        name: Events.GuildMemberUpdate,
        execute: async (oldMember, newMember) => {
            const config = getConfig();
            const boostStarted = !oldMember.premiumSinceTimestamp && !!newMember.premiumSinceTimestamp;
            const boostEnded = !!oldMember.premiumSinceTimestamp && !newMember.premiumSinceTimestamp;

            if (boostStarted) {
                await Logger.log(
                    newMember.guild,
                    'Буст сервера активовано',
                    `<@${newMember.id}> почав бустити сервер.`,
                    '#FF73FA',
                    [
                        { name: 'Учасник', value: `${newMember.user.tag} (${newMember.id})`, inline: true },
                        { name: 'Початок буста', value: `<t:${Math.floor(newMember.premiumSinceTimestamp / 1000)}:F>`, inline: true }
                    ],
                    { channelId: config.channels?.serverLogs }
                );
            }

            if (boostEnded) {
                const boostEndedTimestamp = Math.floor(Date.now() / 1000);
                await Logger.log(
                    newMember.guild,
                    'Буст сервера завершено',
                    `<@${newMember.id}> більше не бустить сервер.`,
                    '#FF4D6D',
                    [
                        { name: 'Учасник', value: `${newMember.user.tag} (${newMember.id})`, inline: true },
                        { name: 'Буст був активний з', value: `<t:${Math.floor(oldMember.premiumSinceTimestamp / 1000)}:F>`, inline: true },
                        { name: 'Завершено', value: `<t:${boostEndedTimestamp}:F>`, inline: true }
                    ],
                    { channelId: config.channels?.serverLogs }
                );
            }

            const boosterRoleId = boosterRolesService.getBoosterRoleId();
            const hadBoosterRole = boosterRoleId ? oldMember.roles.cache.has(boosterRoleId) : false;
            const hasBoosterRole = boosterRoleId ? newMember.roles.cache.has(boosterRoleId) : false;

            if (config.features?.boosterRoles && (boostEnded || (hadBoosterRole && !hasBoosterRole))) {
                console.log(`[BoosterRoles] ${newMember.user.tag} lost booster role`);
                await boosterRolesService.handleBoosterLost(newMember);
            }

            const nitroRelevantUpdate = boostStarted ||
                boostEnded ||
                oldMember.avatar !== newMember.avatar ||
                oldMember.banner !== newMember.banner;

            if (nitroRelevantUpdate) {
                const nitroResult = await checkAndAssignNitroRole(newMember, newMember.user);

                if (nitroResult.action === 'added') {
                    console.log(`[Auto-Nitro] Added role to ${newMember.user.tag} via GuildMemberUpdate (${nitroResult.indicators?.join(', ') || 'no indicators'})`);
                } else if (nitroResult.action === 'removed') {
                    console.log(`[Auto-Nitro] Removed role from ${newMember.user.tag} via GuildMemberUpdate`);
                } else if (nitroResult.action === 'error') {
                    console.warn(`[Auto-Nitro] GuildMemberUpdate sync failed for ${newMember.user.tag}: ${nitroResult.message}`);
                }
            }
        },
    },

    // --- Voice State Update ---
    {
        name: Events.VoiceStateUpdate,
        execute: async (oldState, newState) => {
            if (newState.member?.user.bot) return;

            // Activity tracking on join
            if (!oldState.channelId && newState.channelId) {
                await activityService.updateActivity(newState.member.id, newState.member.user.username);
                await newYearService.trackActivity(newState.member);
            }

            // Voice time tracking for leveling
            await voiceTrackingService.handleVoiceStateUpdate(oldState, newState);
        },
    }
];
