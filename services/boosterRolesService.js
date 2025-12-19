const { ContainerBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

// Color roles configuration
const COLOR_ROLES = {
    'red': { id: '1451305796896821353', color: 0xff0033, name: 'Червоний', emoji: ':heart:' },
    'orange': { id: '1451305887489855690', color: 0xff6a00, name: 'Помаранчевий', emoji: ':orange_heart:' },
    'yellow': { id: '1451305895068962979', color: 0xffff00, name: 'Жовтий', emoji: ':yellow_heart:' },
    'green': { id: '1451305897958703254', color: 0x00ff00, name: 'Зелений', emoji: ':green_heart:' },
    'cyan': { id: '1451306512696737873', color: 0x00d4ff, name: 'Блакитний', emoji: ':light_blue_heart:' },
    'blue': { id: '1451305900911493201', color: 0x0072ff, name: 'Синій', emoji: ':blue_heart:' },
    'purple': { id: '1451305905047208008', color: 0xcc00ff, name: 'Фіолетовий', emoji: ':purple_heart:' },
    'pink': { id: '1451306509928759338', color: 0xff5f9e, name: 'Рожевий', emoji: ':pink_heart:' }
};

const BOOSTER_ROLE_ID = '1280773923411333192';
const BOOSTER_CHANNEL_ID = '1451303104514625629';

/**
 * Get all color role IDs
 */
function getColorRoleIds() {
    return Object.values(COLOR_ROLES).map(role => role.id);
}

/**
 * Check if member is a booster
 */
function isBooster(member) {
    return member.roles.cache.has(BOOSTER_ROLE_ID);
}

/**
 * Get member's current color role (if any)
 */
function getCurrentColorRole(member) {
    const colorRoleIds = getColorRoleIds();
    return member.roles.cache.find(role => colorRoleIds.includes(role.id));
}

/**
 * Build the V2 Components message for booster color selection
 */
function buildColorSelectionMessage() {
    const container = new ContainerBuilder()
        .setAccentColor(0xff73fa);

    // Header
    container.addSectionComponents(section =>
        section
            .addTextDisplayComponents(
                td => td.setContent('## ✨ Кольорові Ролі для Бустерів'),
                td => td.setContent('> Дякуємо за підтримку нашого сервера! 💖'),
                td => td.setContent('Оберіть свій унікальний колір нікнейму:')
            )
            .setThumbnailAccessory(thumb =>
                thumb.setURL('https://cdn.discordapp.com/emojis/1136281571979378758.gif')
            )
    );

    container.addSeparatorComponents(sep => sep.setDivider(true));

    // Color description
    container.addTextDisplayComponents(
        td => td.setContent('🎨 **Доступні кольори:**')
    );

    // First row of buttons (4 colors)
    container.addActionRowComponents(ar =>
        ar.setComponents(
            new ButtonBuilder()
                .setCustomId('booster_color_red')
                .setLabel('Червоний')
                .setEmoji(':heart:')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_color_orange')
                .setLabel('Помаранчевий')
                .setEmoji(':orange_heart:')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_color_yellow')
                .setLabel('Жовтий')
                .setEmoji(':yellow_heart:')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_color_green')
                .setLabel('Зелений')
                .setEmoji(':green_heart:')
                .setStyle(ButtonStyle.Secondary)
        )
    );

    // Second row of buttons (4 colors)
    container.addActionRowComponents(ar =>
        ar.setComponents(
            new ButtonBuilder()
                .setCustomId('booster_color_cyan')
                .setLabel('Блакитний')
                .setEmoji(':light_blue_heart:')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_color_blue')
                .setLabel('Синій')
                .setEmoji(':blue_heart:')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_color_purple')
                .setLabel('Фіолетовий')
                .setEmoji(':purple_heart:')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('booster_color_pink')
                .setLabel('Рожевий')
                .setEmoji(':pink_heart:')
                .setStyle(ButtonStyle.Secondary)
        )
    );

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
 */
async function init(client) {
    console.log('[BoosterRoles] Initializing...');

    try {
        const channel = client.channels.cache.get(BOOSTER_CHANNEL_ID);
        if (!channel) {
            console.warn(`[BoosterRoles] Channel ${BOOSTER_CHANNEL_ID} not found.`);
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
 */
async function handleColorButton(interaction, colorKey) {
    const member = interaction.member;

    // Check if user is a booster
    if (!isBooster(member)) {
        return interaction.reply({
            content: '❌ Ця функція доступна лише для бустерів сервера!\n\n💎 Підтримайте сервер бустом, щоб отримати доступ до унікальних кольорів!',
            flags: MessageFlags.Ephemeral
        });
    }

    // Handle reset
    if (colorKey === 'reset') {
        const currentRole = getCurrentColorRole(member);
        if (currentRole) {
            await member.roles.remove(currentRole);
            return interaction.reply({
                content: '✅ Ваш кольоровий нікнейм було скинуто!',
                flags: MessageFlags.Ephemeral
            });
        } else {
            return interaction.reply({
                content: '❌ У вас немає кольорової ролі для скидання.',
                flags: MessageFlags.Ephemeral
            });
        }
    }

    // Get the color role
    const colorData = COLOR_ROLES[colorKey];
    if (!colorData) {
        return interaction.reply({
            content: '❌ Невідомий колір.',
            flags: MessageFlags.Ephemeral
        });
    }

    try {
        // Remove current color role if any
        const currentRole = getCurrentColorRole(member);
        if (currentRole) {
            await member.roles.remove(currentRole);
        }

        // Add new color role
        await member.roles.add(colorData.id);

        return interaction.reply({
            content: `✅ Вітаю! Тепер твій нікнейм має колір **${colorData.name}** ${colorData.emoji}`,
            flags: MessageFlags.Ephemeral
        });
    } catch (error) {
        console.error('[BoosterRoles] Failed to update roles:', error);
        return interaction.reply({
            content: '❌ Не вдалося оновити роль. Спробуйте пізніше.',
            flags: MessageFlags.Ephemeral
        });
    }
}

/**
 * Handle member losing booster role - remove color role and send DM
 */
async function handleBoosterLost(member) {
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
    BOOSTER_ROLE_ID,
    COLOR_ROLES
};
