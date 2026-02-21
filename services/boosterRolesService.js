/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const { ContainerBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const fs = require('fs');
const path = require('path');

/**
 * Get config dynamically (not cached)
 * @returns {Object} Config object
 */
function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        return JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (error) {
        console.error('[BoosterRoles] Failed to load config:', error.message);
        return { features: {}, boosterRoles: {} };
    }
}

/**
 * Get all color role IDs from config
 * @returns {string[]} Array of role IDs
 */
function getColorRoleIds() {
    const config = getConfig();
    const colors = config.boosterRoles?.colors || {};
    return Object.values(colors).map(c => c.roleId);
}

/**
 * Get booster role ID from config
 * @returns {string|null} Booster role ID
 */
function getBoosterRoleId() {
    return getConfig().boosterRoles?.boosterRoleId || null;
}

/**
 * Get colors configuration
 * @returns {Object} Colors object
 */
function getColors() {
    return getConfig().boosterRoles?.colors || {};
}

/**
 * Check if member is a booster
 * @param {import('discord.js').GuildMember} member 
 * @returns {boolean}
 */
function isBooster(member) {
    const boosterRoleId = getBoosterRoleId();
    if (!boosterRoleId) return false;
    return member.roles.cache.has(boosterRoleId);
}

/**
 * Get member's current color role (if any)
 * @param {import('discord.js').GuildMember} member 
 * @returns {import('discord.js').Role|undefined}
 */
function getCurrentColorRole(member) {
    const colorRoleIds = getColorRoleIds();
    return member.roles.cache.find(role => colorRoleIds.includes(role.id));
}

/**
 * Build color buttons dynamically from config
 * @param {Object} colors - Colors configuration object
 * @returns {ButtonBuilder[][]} Array of button rows
 */
function buildColorButtons(colors) {
    const colorEntries = Object.entries(colors);
    const rows = [];

    // Split into rows of 4 buttons each
    for (let i = 0; i < colorEntries.length; i += 4) {
        const rowColors = colorEntries.slice(i, i + 4);
        const buttons = rowColors.map(([key, data]) =>
            new ButtonBuilder()
                .setCustomId(`booster_color_${key}`)
                .setLabel(data.name)
                .setEmoji(data.emoji)
                .setStyle(ButtonStyle.Secondary)
        );
        rows.push(buttons);
    }

    return rows;
}

/**
 * Build the V2 Components message for booster color selection
 * @returns {ContainerBuilder}
 */
function buildColorSelectionMessage() {
    const config = getConfig();
    const boosterConfig = config.boosterRoles || {};
    const colors = boosterConfig.colors || {};
    const accentColor = parseInt(boosterConfig.accentColor || '0xff73fa', 16);
    const thumbnailUrl = boosterConfig.thumbnailUrl || 'https://cdn.discordapp.com/emojis/1136281571979378758.gif';

    const container = new ContainerBuilder()
        .setAccentColor(accentColor);

    // Header
    container.addSectionComponents(section =>
        section
            .addTextDisplayComponents(
                td => td.setContent('## ✨ Кольорові Ролі для Бустерів'),
                td => td.setContent('> Дякуємо за підтримку нашого сервера! 💖'),
                td => td.setContent('Оберіть свій унікальний колір нікнейму:')
            )
            .setThumbnailAccessory(thumb =>
                thumb.setURL(thumbnailUrl)
            )
    );

    container.addSeparatorComponents(sep => sep.setDivider(true));

    // Color description
    container.addTextDisplayComponents(
        td => td.setContent('🎨 **Доступні кольори:**')
    );

    // Dynamically generated button rows
    const buttonRows = buildColorButtons(colors);
    for (const buttons of buttonRows) {
        container.addActionRowComponents(ar => ar.setComponents(...buttons));
    }

    // Reset button
    container.addActionRowComponents(ar =>
        ar.setComponents(
            new ButtonBuilder()
                .setCustomId('booster_color_reset')
                .setLabel('Скинути колір')
                .setEmoji('🗑️')
                .setStyle(ButtonStyle.Danger)
        )
    );

    container.addSeparatorComponents(sep => sep.setDivider(true));

    // Footer note
    container.addTextDisplayComponents(
        td => td.setContent('*Ви можете змінити колір у будь-який момент!*'),
        td => td.setContent('-# Ці ролі доступні лише для бустерів сервера 💎')
    );

    return container;
}

/**
 * Initialize booster roles channel - clear and send new message
 * @param {import('discord.js').Client} client 
 */
async function init(client) {
    const config = getConfig();

    // Check if feature is enabled
    if (!config.features?.boosterRoles) {
        console.log('[BoosterRoles] Feature disabled in config, skipping initialization.');
        return;
    }

    const channelId = config.boosterRoles?.channelId;
    if (!channelId) {
        console.warn('[BoosterRoles] No channel ID configured.');
        return;
    }

    console.log('[BoosterRoles] Initializing...');

    try {
        const channel = client.channels.cache.get(channelId);
        if (!channel) {
            console.warn(`[BoosterRoles] Channel ${channelId} not found in cache.`);
            return;
        }

        // Delete all messages in the channel
        console.log('[BoosterRoles] Clearing channel messages...');
        let deleted;
        do {
            deleted = await channel.bulkDelete(100, true).catch(() => ({ size: 0 }));
        } while (deleted.size > 0);

        // Also delete messages older than 14 days (can't bulk delete those)
        const oldMessages = await channel.messages.fetch({ limit: 100 });
        for (const msg of oldMessages.values()) {
            try {
                await msg.delete();
                // Small delay to respect rate limits
                await new Promise(r => setTimeout(r, 300));
            } catch (e) {
                // Ignore errors for already deleted messages
            }
        }

        // Send new color selection message
        const container = buildColorSelectionMessage();
        await channel.send({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });

        console.log('[BoosterRoles] Color selection message sent successfully!');
    } catch (error) {
        console.error('[BoosterRoles] Failed to initialize:', error);
    }
}

/**
 * Handle color button press
 * @param {import('discord.js').ButtonInteraction} interaction 
 * @param {string} colorKey 
 */
async function handleColorButton(interaction, colorKey) {
    // Defer to prevent race conditions
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const member = interaction.member;

    // Check if user is a booster
    if (!isBooster(member)) {
        return interaction.editReply({
            content: '❌ Ця функція доступна лише для бустерів сервера!\n\n💎 Підтримайте сервер бустом, щоб отримати доступ до унікальних кольорів!'
        });
    }

    // Handle reset
    if (colorKey === 'reset') {
        const currentRole = getCurrentColorRole(member);
        if (currentRole) {
            await member.roles.remove(currentRole);
            return interaction.editReply({
                content: '✅ Ваш кольоровий нікнейм було скинуто!'
            });
        } else {
            return interaction.editReply({
                content: '❌ У вас немає кольорової ролі для скидання.'
            });
        }
    }

    // Get the color role from config
    const colors = getColors();
    const colorData = colors[colorKey];
    if (!colorData) {
        return interaction.editReply({
            content: '❌ Невідомий колір.'
        });
    }

    try {
        // Remove current color role if any
        const currentRole = getCurrentColorRole(member);
        if (currentRole) {
            await member.roles.remove(currentRole);
        }

        // Add new color role
        await member.roles.add(colorData.roleId);

        return interaction.editReply({
            content: `✅ Вітаю! Тепер твій нікнейм має колір **${colorData.name}** ${colorData.emoji}`
        });
    } catch (error) {
        console.error('[BoosterRoles] Failed to update roles:', error);
        return interaction.editReply({
            content: '❌ Не вдалося оновити роль. Спробуйте пізніше.'
        });
    }
}

/**
 * Handle member losing booster role - remove color role and send DM
 * @param {import('discord.js').GuildMember} member 
 */
async function handleBoosterLost(member) {
    const config = getConfig();

    // Check if feature is enabled
    if (!config.features?.boosterRoles) return;

    const currentRole = getCurrentColorRole(member);

    if (currentRole) {
        try {
            // Remove color role
            await member.roles.remove(currentRole);
            console.log(`[BoosterRoles] Removed color role from ${member.user.tag}`);

            // Send DM
            try {
                await member.send({
                    content: `# 💔 Дякуємо за підтримку!\n\nПривіт, **${member.displayName}**!\n\nМи щиро вдячні, що ти підтримував(ла) наш сервер бустами! 💖\n\nНа жаль, твій буст закінчився або був прибраний, тому ми забрали твою кольорову роль.\n\n**Якщо ти знову захочеш підтримати нас** — ми завжди будемо раді бачити тебе серед наших бустерів! ✨\n\nДо зустрічі на сервері! 🐾`
                });
                console.log(`[BoosterRoles] Sent farewell DM to ${member.user.tag}`);
            } catch (dmError) {
                console.warn(`[BoosterRoles] Could not send DM to ${member.user.tag}:`, dmError.message);
            }
        } catch (error) {
            console.error(`[BoosterRoles] Failed to remove color role from ${member.user.tag}:`, error);
        }
    }
}

module.exports = {
    init,
    handleColorButton,
    handleBoosterLost,
    isBooster,
    getColorRoleIds,
    getCurrentColorRole,
    getBoosterRoleId,
    getColors
};
