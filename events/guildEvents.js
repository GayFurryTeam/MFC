/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const { Events } = require('discord.js');
const Logger = require('../utils/logger');
const fs = require('fs');
const path = require('path');
const { moderateMemeChannel, moderateAssociationGame, moderateEditedMessage, init: initModeration } = require('../services/moderationService');
const countingService = require('../services/countingService');
const markovService = require('../services/markovService');
const activityService = require('../services/activityService');
const boosterRolesService = require('../services/boosterRolesService');
const newYearService = require('../services/newYearService');

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        return { features: { inviteLogging: true } };
    }
}

module.exports = [
    // --- Invites ---
    {
        name: Events.ClientReady,
        once: true,
        execute: async (client) => {
            const config = getConfig();
            const channelId = config.channels?.markovChannel;
            if (!channelId) return;

            await markovService.init();
            await initModeration();
            await boosterRolesService.init(client);

            const channel = client.channels.cache.get(channelId);
            if (channel) {
                const isEmpty = await markovService.isEmpty();
                if (isEmpty) {
                    await markovService.backfill(channel);
                }
            } else {
                console.warn(`Markov channel ${channelId} not found.`);
            }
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

            // Feature: Markov Chatbot (markinim-style)
            const config = getConfig();
            if (config.channels?.markovChannel && message.channel.id === config.channels.markovChannel) {
                // Train on every message in this channel
                await markovService.train(message.content);

                // Check if mentioned
                const isMentioned = message.mentions.has(message.client.user);

                // Check if replying to the bot
                let isReplyToBot = false;
                if (message.reference?.messageId) {
                    try {
                        const repliedMessage = await message.channel.messages.fetch(message.reference.messageId);
                        if (repliedMessage.author.id === message.client.user.id) {
                            isReplyToBot = true;
                        }
                    } catch {
                        // Failed to fetch referenced message, ignore
                    }
                }

                // Use markinim-style shouldRespond (percentage-based with anti-flood)
                const markovConfig = config.markov || {};
                const shouldRespond = markovService.shouldRespond({
                    channelId: message.channel.id,
                    isMentioned,
                    isReplyToBot,
                    config: markovConfig
                });

                if (shouldRespond) {
                    const response = await markovService.generate();
                    if (response) {
                        // Reply to the user's message if they replied to bot or mentioned it
                        if (isReplyToBot || isMentioned) {
                            await message.reply(response);
                        } else {
                            await message.channel.send(response);
                        }
                    }
                }
            }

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

            let executor = null;
            try {
                const auditLogs = await message.guild.fetchAuditLogs({
                    limit: 1,
                    type: 72, // AuditLogEvent.MessageDelete
                });
                const deletionLog = auditLogs.entries.first();

                // Check if the audit log is relevant (created recently and targets the message author)
                // Note: Discord doesn't give us the deleted message ID in audit logs, only the channel and target user.
                // We assume if a log exists created very recently targeting this user in this channel, it's the one.
                if (deletionLog &&
                    deletionLog.target.id === message.author.id &&
                    deletionLog.extra.channel.id === message.channel.id &&
                    (Date.now() - deletionLog.createdTimestamp) < 5000) {
                    executor = deletionLog.executor;
                }
            } catch (error) {
                console.error('Error fetching audit logs:', error);
            }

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

    // --- Booster Role Lost ---
    {
        name: Events.GuildMemberUpdate,
        execute: async (oldMember, newMember) => {
            const config = getConfig();
            if (!config.features?.boosterRoles) return;

            const boosterRoleId = boosterRolesService.getBoosterRoleId();
            if (!boosterRoleId) return;

            // Check if member lost the booster role
            const hadBoosterRole = oldMember.roles.cache.has(boosterRoleId);
            const hasBoosterRole = newMember.roles.cache.has(boosterRoleId);

            if (hadBoosterRole && !hasBoosterRole) {
                console.log(`[BoosterRoles] ${newMember.user.tag} lost booster role`);
                await boosterRolesService.handleBoosterLost(newMember);
            }
        },
    },

    // --- Voice State Update (New Year Activity Tracking) ---
    {
        name: Events.VoiceStateUpdate,
        execute: async (oldState, newState) => {
            if (newState.member?.user.bot) return;

            // User joined a voice channel
            if (!oldState.channelId && newState.channelId) {
                await activityService.updateActivity(newState.member.id, newState.member.user.username);
                await newYearService.trackActivity(newState.member);
            }
        },
    }
];
