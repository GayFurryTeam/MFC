const { Events, MessageFlags, ContainerBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { fetchUserWithClan, buildFullUserContainer } = require('../utils/userInfoBuilder');
const boosterRolesService = require('../services/boosterRolesService');
const marriageService = require('../services/marriageService');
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
        const configPath = path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction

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
        // Admin settings panel: buttons, select menus and modals with settings_* ids
        if (interaction.customId?.startsWith('settings_')) {
            const settingsCommand = interaction.client.commands.get('settings');

            if (settingsCommand?.handleInteraction) {
                try {
                    await settingsCommand.handleInteraction(interaction);
                } catch (error) {
                    console.error('[Settings] Interaction error:', error);
                    const payload = {
                        content: '❌ Не вдалося обробити налаштування.',
                        flags: MessageFlags.Ephemeral
                    };

                    if (interaction.replied || interaction.deferred) {
                        await interaction.followUp(payload).catch(() => null);
                    } else {
                        await interaction.reply(payload).catch(() => null);
                    }
                }
            } else {
                await interaction.reply({
                    content: '❌ Модуль налаштувань недоступний. Перезапустіть бота.',
                    flags: MessageFlags.Ephemeral
                }).catch(() => null);
            }
            return;
        }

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

                    const container = new ContainerBuilder().setAccentColor("#5865F2");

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

            // Marriage Accept Button
            if (customId.startsWith('marriage_accept_')) {
                const parts = customId.split('_');
                const proposerId = parts[2];
                const targetId = parts[3];

                if (interaction.user.id !== targetId) {
                    return interaction.reply({
                        content: '❌ Тільки та людина, якій зробили пропозицію, може відповісти!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                try {
                    await marriageService.marry(proposerId, targetId);

                    // Disable buttons
                    const disabledRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId('marriage_accept_done')
                            .setLabel('Прийнято!')
                            .setStyle(ButtonStyle.Success)
                            .setEmoji('💍')
                            .setDisabled(true),
                        new ButtonBuilder()
                            .setCustomId('marriage_decline_done')
                            .setLabel('Відхилити')
                            .setStyle(ButtonStyle.Secondary)
                            .setEmoji('❌')
                            .setDisabled(true)
                    );

                    const embed = new EmbedBuilder()
                        .setColor("#FF69B4")
                        .setTitle('💒 Вітаємо з одруженням!')
                        .setDescription(`<@${proposerId}> та <@${targetId}> тепер одружені! 🎉💕`)
                        .setTimestamp();

                    await interaction.update({ embeds: [embed], components: [disabledRow] });
                } catch (err) {
                    console.error('[Marriage] Accept error:', err);
                    await interaction.reply({
                        content: `❌ ${err.message || 'Помилка при одруженні.'}`,
                        flags: MessageFlags.Ephemeral
                    });
                }
                return;
            }

            // Marriage Decline Button
            if (customId.startsWith('marriage_decline_')) {
                const parts = customId.split('_');
                const proposerId = parts[2];
                const targetId = parts[3];

                if (interaction.user.id !== targetId) {
                    return interaction.reply({
                        content: '❌ Тільки та людина, якій зробили пропозицію, може відповісти!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const disabledRow = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('marriage_accept_done')
                        .setLabel('Прийняти')
                        .setStyle(ButtonStyle.Secondary)
                        .setEmoji('✅')
                        .setDisabled(true),
                    new ButtonBuilder()
                        .setCustomId('marriage_decline_done')
                        .setLabel('Відхилено')
                        .setStyle(ButtonStyle.Danger)
                        .setEmoji('💔')
                        .setDisabled(true)
                );

                const embed = new EmbedBuilder()
                    .setColor("#95A5A6")
                    .setTitle('💔 Пропозицію відхилено')
                    .setDescription(`<@${targetId}> відхилив/відхилила пропозицію від <@${proposerId}>.`)
                    .setTimestamp();

                await interaction.update({ embeds: [embed], components: [disabledRow] });
                return;
            }

            // Divorce Confirm Button
            if (customId.startsWith('divorce_confirm_')) {
                const userId = customId.replace('divorce_confirm_', '');

                if (interaction.user.id !== userId) {
                    return interaction.reply({
                        content: '❌ Це не ваше підтвердження!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                try {
                    const partnerId = await marriageService.divorce(userId);

                    // Update the ephemeral confirmation message
                    const doneEmbed = new EmbedBuilder()
                        .setColor("#95A5A6")
                        .setTitle('💔 Розлучення підтверджено')
                        .setDescription('Шлюб було розірвано.')
                        .setTimestamp();

                    const disabledRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId('divorce_done_1')
                            .setLabel('Підтверджено')
                            .setStyle(ButtonStyle.Danger)
                            .setDisabled(true),
                        new ButtonBuilder()
                            .setCustomId('divorce_done_2')
                            .setLabel('Скасувати')
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(true)
                    );

                    await interaction.update({ embeds: [doneEmbed], components: [disabledRow] });

                    // Send public notification with ping
                    const publicEmbed = new EmbedBuilder()
                        .setColor("#95A5A6")
                        .setTitle('💔 Розлучення')
                        .setDescription(`${interaction.user} та <@${partnerId}> більше не одружені.`)
                        .setTimestamp();

                    await interaction.channel.send({
                        content: `<@${partnerId}>, ваш шлюб було розірвано 💔`,
                        embeds: [publicEmbed]
                    });
                } catch (err) {
                    console.error('[Marriage] Divorce confirm error:', err);
                    await interaction.reply({
                        content: `❌ ${err.message || 'Помилка при розлученні.'}`,
                        flags: MessageFlags.Ephemeral
                    });
                }
                return;
            }

            // Divorce Cancel Button
            if (customId.startsWith('divorce_cancel_')) {
                const userId = customId.replace('divorce_cancel_', '');

                if (interaction.user.id !== userId) {
                    return interaction.reply({
                        content: '❌ Це не ваше підтвердження!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                const embed = new EmbedBuilder()
                    .setColor("#57F287")
                    .setTitle('✅ Розлучення скасовано')
                    .setDescription('Ваш шлюб залишається в силі! 💕')
                    .setTimestamp();

                const disabledRow = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('divorce_done_1')
                        .setLabel('Підтвердити')
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(true),
                    new ButtonBuilder()
                        .setCustomId('divorce_done_2')
                        .setLabel('Скасовано')
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(true)
                );

                await interaction.update({ embeds: [embed], components: [disabledRow] });
                return;
            }
        }

        // Handle Modal Submissions
        if (interaction.isModalSubmit()) {
            const config = getConfig();

            if (interaction.customId === 'offer_modal') {
                const topic = interaction.fields.getTextInputValue('offer_topic');
                const description = interaction.fields.getTextInputValue('offer_description');

                const embed = new EmbedBuilder()
                    .setColor('#57F287')
                    .setTitle('📝 Нова пропозиція')
                    .addFields(
                        { name: '📌 Тема', value: topic },
                        { name: '📄 Опис', value: description }
                    )
                    .setAuthor({
                        name: interaction.user.username,
                        iconURL: interaction.user.displayAvatarURL({ size: 64 })
                    })
                    .setFooter({ text: `User ID: ${interaction.user.id}` })
                    .setTimestamp();

                const channelId = config.channels?.offers || config.channels?.serverLogs;
                if (channelId) {
                    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
                    if (channel) {
                        await channel.send({ embeds: [embed] });
                    }
                }

                await interaction.reply({
                    content: '✅ Вашу пропозицію надіслано адміністрації! Дякуємо за зворотний зв\'язок.',
                    flags: MessageFlags.Ephemeral
                });
                return;
            }

            if (interaction.customId === 'report_modal') {
                const type = interaction.fields.getTextInputValue('report_type');
                const description = interaction.fields.getTextInputValue('report_description');

                const embed = new EmbedBuilder()
                    .setColor('#ED4245')
                    .setTitle('🚨 Нова скарга')
                    .addFields(
                        { name: '📌 Тип скарги', value: type },
                        { name: '📄 Опис', value: description }
                    )
                    .setAuthor({
                        name: interaction.user.username,
                        iconURL: interaction.user.displayAvatarURL({ size: 64 })
                    })
                    .setFooter({ text: `User ID: ${interaction.user.id}` })
                    .setTimestamp();

                const channelId = config.channels?.reports || config.channels?.serverLogs;
                if (channelId) {
                    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
                    if (channel) {
                        await channel.send({ embeds: [embed] });
                    }
                }

                await interaction.reply({
                    content: '✅ Вашу скаргу надіслано адміністрації! Дякуємо за зворотний зв\'язок.',
                    flags: MessageFlags.Ephemeral
                });
                return;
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

        // Commands with ephemeral/modal responses can be used in any channel
        const channelBypassCommands = ['offer', 'report', 'tag', 'birthday', 'clan', 'ai', 'offline', 'settings'];

        if (allowedChannel && interaction.channelId !== allowedChannel && !channelBypassCommands.includes(interaction.commandName)) {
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
                            .setColor("#5865F2")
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
