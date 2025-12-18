const { Events, MessageFlags, ContainerBuilder, EmbedBuilder } = require('discord.js');
const { fetchUserWithClan, buildFullUserContainer } = require('../utils/userInfoBuilder');
const boosterRolesService = require('../services/boosterRolesService');
const fs = require('fs');
const path = require('path');

// Rate limiting map: userId -> { count, resetTime }
const rateLimits = new Map();

// Clean up expired rate limits every 60 seconds
setInterval(() => {
    const now = Date.now();
    for (const [userId, data] of rateLimits.entries()) {
        if (now > data.resetTime) {
            rateLimits.delete(userId);
        }
    }
}, 60000);

// Read config dynamically (not cached by require)
function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        const configData = fs.readFileSync(configPath, 'utf-8');
        return JSON.parse(configData);
    } catch {
        return { channels: {}, rateLimit: { enabled: false } };
    }
}

function checkRateLimit(userId) {
    const config = getConfig();
    if (!config.rateLimit?.enabled) return { allowed: true };

    const now = Date.now();
    const windowMs = (config.rateLimit.windowSeconds || 10) * 1000;
    const maxCommands = config.rateLimit.maxCommands || 5;

    let userData = rateLimits.get(userId);

    if (!userData || now > userData.resetTime) {
        userData = { count: 1, resetTime: now + windowMs };
        rateLimits.set(userId, userData);
        return { allowed: true };
    }

    if (userData.count >= maxCommands) {
        const retryAfter = Math.ceil((userData.resetTime - now) / 1000);
        return { allowed: false, retryAfter };
    }

    userData.count++;
    return { allowed: true };
}
// Fetch guild info via Discord API
async function fetchGuildPreview(client, guildId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/guilds/${guildId}/preview`, {
            headers: {
                'Authorization': `Bot ${client.token}`
            }
        });
        if (response.ok) {
            return await response.json();
        }
    } catch (error) {
        console.error('Failed to fetch guild preview:', error);
    }
    return null;
}

module.exports = {
    name: Events.InteractionCreate,
    execute: async (interaction) => {
        // Handle Button Interactions
        if (interaction.isButton()) {
            const customId = interaction.customId;

            // Tag Info Button
            if (customId.startsWith('taginfo_')) {
                const guildId = customId.replace('taginfo_', '');

                try {
                    const guildPreview = await fetchGuildPreview(interaction.client, guildId);

                    if (!guildPreview) {
                        return interaction.reply({
                            content: '❌ Не вдалося отримати інформацію про сервер тегу.',
                            flags: MessageFlags.Ephemeral
                        });
                    }

                    const container = new ContainerBuilder().setAccentColor(0x5865F2);

                    // Header with server icon
                    container.addSectionComponents(section =>
                        section
                            .addTextDisplayComponents(
                                td => td.setContent(`### 🏷️ ${guildPreview.name}`),
                                td => td.setContent(`**ID:** \`${guildPreview.id}\``)
                            )
                            .setThumbnailAccessory(thumb => {
                                if (guildPreview.icon) {
                                    return thumb.setURL(`https://cdn.discordapp.com/icons/${guildPreview.id}/${guildPreview.icon}.png?size=256`);
                                }
                                return thumb.setURL('https://cdn.discordapp.com/embed/avatars/0.png');
                            })
                    );

                    container.addSeparatorComponents(sep => sep);

                    // Server info
                    container.addTextDisplayComponents(
                        td => td.setContent('**📊 Статистика**'),
                        td => td.setContent(`**Учасників:** ${guildPreview.approximate_member_count?.toLocaleString() || 'Невідомо'}`),
                        td => td.setContent(`**Онлайн:** ${guildPreview.approximate_presence_count?.toLocaleString() || 'Невідомо'}`)
                    );

                    if (guildPreview.description) {
                        container.addSeparatorComponents(sep => sep);
                        container.addTextDisplayComponents(
                            td => td.setContent('**📝 Опис**'),
                            td => td.setContent(guildPreview.description)
                        );
                    }

                    // Features
                    if (guildPreview.features && guildPreview.features.length > 0) {
                        container.addSeparatorComponents(sep => sep);
                        const featuresText = guildPreview.features
                            .slice(0, 10)
                            .map(f => `\`${f}\``)
                            .join(', ');
                        container.addTextDisplayComponents(
                            td => td.setContent('**✨ Особливості**'),
                            td => td.setContent(featuresText)
                        );
                    }

                    await interaction.reply({
                        components: [container],
                        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
                    });
                } catch (error) {
                    console.error('Error handling taginfo button:', error);
                    await interaction.reply({
                        content: '❌ Помилка при отриманні інформації про тег.',
                        flags: MessageFlags.Ephemeral
                    });
                }
                return;
            }

            // User Full Info Button
            if (customId.startsWith('userinfo_full_')) {
                const userId = customId.replace('userinfo_full_', '');

                try {
                    const member = await interaction.guild.members.fetch(userId).catch(() => null);
                    if (!member) {
                        return interaction.reply({
                            content: '❌ Учасника не знайдено на сервері.',
                            flags: MessageFlags.Ephemeral
                        });
                    }

                    const user = member.user;
                    const fetchedUser = await user.fetch().catch(() => user);

                    // Fetch clan info
                    const apiUser = await fetchUserWithClan(interaction.client, userId);
                    const clan = apiUser?.clan || null;

                    // Build full V2 container using utility
                    const container = await buildFullUserContainer(
                        interaction.client,
                        interaction.guild,
                        member,
                        fetchedUser,
                        clan
                    );

                    await interaction.reply({
                        components: [container],
                        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
                    });
                } catch (error) {
                    console.error('Error handling userinfo_full button:', error);
                    await interaction.reply({
                        content: '❌ Помилка при отриманні інформації.',
                        flags: MessageFlags.Ephemeral
                    });
                }
                return;
            }

            // Booster Color Buttons
            if (customId.startsWith('booster_color_')) {
                const colorKey = customId.replace('booster_color_', '');
                return boosterRolesService.handleColorButton(interaction, colorKey);
            }
        }

        // Handle Autocomplete
        if (interaction.isAutocomplete()) {
            const command = interaction.client.commands.get(interaction.commandName);
            if (command?.autocomplete) {
                try {
                    await command.autocomplete(interaction);
                } catch (error) {
                    console.error(`Autocomplete error for ${interaction.commandName}:`, error);
                }
            }
            return;
        }

        if (!interaction.isChatInputCommand()) return;

        const config = getConfig();
        const allowedChannel = config.channels?.commandsAllowed;

        if (allowedChannel && interaction.channelId !== allowedChannel) {
            return interaction.reply({
                content: `Команди можна використовувати лише в спеціальному каналі (<#${allowedChannel}>)!`,
                flags: MessageFlags.Ephemeral
            });
        }

        // Rate limiting check
        const rateCheck = checkRateLimit(interaction.user.id);
        if (!rateCheck.allowed) {
            return interaction.reply({
                content: `⏰ Занадто багато команд! Зачекайте ${rateCheck.retryAfter} секунд.`,
                flags: MessageFlags.Ephemeral
            });
        }

        const command = interaction.client.commands.get(interaction.commandName);

        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }

        try {
            // Track Usage
            const db = require('../db');
            const cmdName = interaction.commandName;

            // 1. Update DB (All-time)
            try {
                await db.query(`
                    INSERT INTO command_stats (command_name, usage_count, last_used)
                    VALUES ($1, 1, NOW())
                    ON CONFLICT (command_name)
                    DO UPDATE SET usage_count = command_stats.usage_count + 1, last_used = NOW();
                `, [cmdName]);
            } catch (err) {
                console.error('Failed to update command stats in DB:', err);
            }

            // 2. Update Session Stats
            const currentSession = interaction.client.commandStats.get(cmdName) || 0;
            interaction.client.commandStats.set(cmdName, currentSession + 1);

            // 3. Log to channel
            try {
                const config = require('../config.json');
                const logChannelId = config.channels?.commandLogs;
                if (logChannelId) {
                    const logChannel = await interaction.client.channels.fetch(logChannelId).catch(() => null);
                    if (logChannel) {
                        const options = interaction.options.data.map(opt => `\`${opt.name}\`: ${opt.value}`).join(', ') || 'немає';
                        const logEmbed = new EmbedBuilder()
                            .setColor(0x5865F2)
                            .setAuthor({
                                name: interaction.user.username,
                                iconURL: interaction.user.displayAvatarURL({ size: 32 })
                            })
                            .setDescription(`**/${cmdName}**${options !== 'немає' ? `\n${options}` : ''}`)
                            .setFooter({ text: `User ID: ${interaction.user.id}` })
                            .setTimestamp();
                        logChannel.send({ embeds: [logEmbed] }).catch(() => { });
                    }
                }
            } catch (err) {
                // Ignore logging errors
            }

            await command.execute(interaction);
        } catch (error) {
            console.error(`Error executing ${interaction.commandName}`);
            console.error(error);
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content: 'There was an error while executing this command!', flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: 'There was an error while executing this command!', flags: MessageFlags.Ephemeral });
            }
        }
    },
};
