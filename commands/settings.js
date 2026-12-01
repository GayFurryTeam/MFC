const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    MessageFlags,
    ContainerBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    ModalBuilder,
    TextInputStyle,
    ChannelType,
    InteractionContextType,
    SeparatorSpacingSize,
} = require('discord.js');

const settingsService = require('../services/settingsService');

const TABS = [
    { id: 'features', label: 'Функції', emoji: '🧩' },
    { id: 'channels', label: 'Канали', emoji: '📢' },
    { id: 'ghost', label: 'Ghost Ping', emoji: '👻' },
    { id: 'params', label: 'Параметри', emoji: '🎚️' },
];

const CUSTOM_ID = {
    tab: 'settings_tab_',
    featureToggle: 'settings_feature_toggle',
    channelPick: 'settings_channel_pick',
    channelSet: 'settings_channel_set_',
    ghostAdd: 'settings_ghost_add',
    ghostRemove: 'settings_ghost_remove',
    ghostToggle: 'settings_ghost_toggle',
    numberPick: 'settings_number_pick',
    rateLimitToggle: 'settings_ratelimit_toggle',
    modal: 'settings_modal_',
    modalInput: 'settings_value',
};

function truncate(value, max) {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function hasAdminAccess(interaction) {
    if (!interaction.guild) return false;
    return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

function isTab(tabId) {
    return TABS.some(tab => tab.id === tabId);
}

function describeChannel(guild, channelId) {
    if (!channelId) return 'не налаштовано';
    const channel = guild?.channels?.cache?.get(channelId);
    if (!channel) return `ID ${channelId} (не знайдено)`;
    return `#${channel.name}`;
}

function canViewChannel(guild, channelId) {
    const channel = guild?.channels?.cache?.get(channelId);
    const me = guild?.members?.me;
    if (!channel || !me) return true;

    const permissions = channel.permissionsFor?.(me);
    return permissions ? permissions.has(PermissionFlagsBits.ViewChannel) : true;
}

async function replyEphemeral(interaction, content) {
    const payload = { content, flags: MessageFlags.Ephemeral };

    if (!interaction.isRepliable()) return;
    if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload).catch(() => null);
        return;
    }
    await interaction.reply(payload).catch(() => null);
}

async function updatePanel(interaction, tab) {
    return interaction.update({
        components: [buildPanel(interaction, tab)],
        flags: MessageFlags.IsComponentsV2,
    });
}

function createBaseContainer(interaction, tab) {
    const guild = interaction.guild;
    const iconUrl = guild?.iconURL({ size: 128 }) || interaction.client.user.displayAvatarURL({ size: 128 });

    const container = new ContainerBuilder().setAccentColor(0x5865F2);

    container.addSectionComponents(section =>
        section
            .addTextDisplayComponents(
                td => td.setContent('### ⚙️ Налаштування сервера'),
                td => td.setContent('> Керування функціями, каналами та параметрами бота.\n> Зміни застосовуються одразу.')
            )
            .setThumbnailAccessory(thumb => thumb.setURL(iconUrl))
    );

    container.addActionRowComponents(ar =>
        ar.addComponents(...TABS.map(tabInfo => new ButtonBuilder()
            .setCustomId(`${CUSTOM_ID.tab}${tabInfo.id}`)
            .setLabel(tabInfo.label)
            .setEmoji(tabInfo.emoji)
            .setStyle(tabInfo.id === tab ? ButtonStyle.Primary : ButtonStyle.Secondary)
            .setDisabled(tabInfo.id === tab)))
    );

    container.addSeparatorComponents(sep => sep
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Large));

    return container;
}

function withFooter(container) {
    container.addSeparatorComponents(sep => sep
        .setDivider(false)
        .setSpacing(SeparatorSpacingSize.Small));
    container.addTextDisplayComponents(td =>
        td.setContent('-# Зміни зберігаються у файлі конфігурації та записуються в канал логів сервера.')
    );
    return container;
}

function addFeaturesContent(container) {
    const features = settingsService.FEATURES;
    const enabledCount = features.filter(feature => settingsService.isFeatureEnabled(feature.key)).length;

    container.addTextDisplayComponents(td => td.setContent(
        `**🧩 Функції**\n> Увімкнено **${enabledCount}** з **${features.length}**.\n> Оберіть функцію нижче, щоб перемкнути її.`
    ));

    container.addActionRowComponents(ar =>
        ar.addComponents(new StringSelectMenuBuilder()
            .setCustomId(CUSTOM_ID.featureToggle)
            .setPlaceholder('Увімкнути / вимкнути функцію')
            .addOptions(features.map(feature => ({
                label: truncate(`${settingsService.isFeatureEnabled(feature.key) ? '✅' : '❌'} ${feature.label}`, 100),
                description: truncate(feature.description, 100),
                value: feature.key,
            }))))
    );
}

function addChannelsContent(container, guild) {
    container.addTextDisplayComponents(td => td.setContent(
        '**📢 Канали**\n> Оберіть налаштування, щоб змінити канал.\n> ⚠️ — бот не має доступу до каналу.'
    ));

    container.addActionRowComponents(ar =>
        ar.addComponents(new StringSelectMenuBuilder()
            .setCustomId(CUSTOM_ID.channelPick)
            .setPlaceholder('Оберіть канал для зміни')
            .addOptions(settingsService.CHANNELS.map(channel => {
                const channelId = settingsService.get(channel.path);
                const warning = channelId && !canViewChannel(guild, channelId) ? ' ⚠️' : '';

                return {
                    label: truncate(channel.label, 100),
                    description: truncate(`${describeChannel(guild, channelId)}${warning}`, 100),
                    value: channel.path,
                };
            })))
    );
}

function buildChannelPicker(interaction, channelDef) {
    const guild = interaction.guild;
    const container = createBaseContainer(interaction, 'channels');

    container.addTextDisplayComponents(td => td.setContent(
        `**📢 Канали → ${channelDef.label}**\n> Поточний канал: ${describeChannel(guild, settingsService.get(channelDef.path))}\n> Оберіть новий канал нижче.`
    ));

    const currentChannelId = settingsService.get(channelDef.path);
    const channelSelect = new ChannelSelectMenuBuilder()
        .setCustomId(`${CUSTOM_ID.channelSet}${channelDef.path}`)
        .setPlaceholder('Оберіть канал')
        .setMinValues(1)
        .setMaxValues(1);

    if (currentChannelId && guild?.channels?.cache?.has(currentChannelId)) {
        channelSelect.setDefaultChannels(currentChannelId);
    }

    container.addActionRowComponents(ar => ar.addComponents(channelSelect));

    container.addActionRowComponents(ar =>
        ar.addComponents(new ButtonBuilder()
            .setCustomId(`${CUSTOM_ID.tab}channels`)
            .setLabel('Назад')
            .setEmoji('↩️')
            .setStyle(ButtonStyle.Secondary))
    );

    return withFooter(container);
}

function addGhostPingContent(container, guild) {
    const enabled = settingsService.isFeatureEnabled('ghostPing');
    const channels = settingsService.get(settingsService.GHOST_PING_PATH, []);
    const channelList = Array.isArray(channels) && channels.length > 0
        ? channels.map(channelId => `<#${channelId}>`).join(', ')
        : '*список порожній*';

    container.addSectionComponents(section =>
        section
            .addTextDisplayComponents(td => td.setContent(
                '**👻 Ghost Ping**\n' +
                '> Бот пінгує нового учасника в обраних каналах і одразу видаляє повідомлення.\n' +
                `> Статус: ${enabled ? '✅ **увімкнено**' : '❌ **вимкнено**'}\n` +
                `> Канали: ${channelList}`
            ))
            .setButtonAccessory(button =>
                button
                    .setCustomId(CUSTOM_ID.ghostToggle)
                    .setLabel(enabled ? 'Вимкнути' : 'Увімкнути')
                    .setEmoji({ name: enabled ? '🔕' : '🔔' })
                    .setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success))
    );

    container.addActionRowComponents(ar =>
        ar.addComponents(new ChannelSelectMenuBuilder()
            .setCustomId(CUSTOM_ID.ghostAdd)
            .setPlaceholder('➕ Додати канал до Ghost Ping')
            .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice)
            .setMinValues(1)
            .setMaxValues(1))
    );

    if (Array.isArray(channels) && channels.length > 0) {
        container.addActionRowComponents(ar =>
            ar.addComponents(new StringSelectMenuBuilder()
                .setCustomId(CUSTOM_ID.ghostRemove)
                .setPlaceholder('➖ Прибрати канал зі списку')
                .addOptions(channels.slice(0, settingsService.MAX_GHOST_PING_CHANNELS).map(channelId => ({
                    label: truncate(`Прибрати ${describeChannel(guild, channelId)}`, 100),
                    value: channelId,
                }))))
        );
    }
}

function addParamsContent(container) {
    const rateLimitEnabled = settingsService.isEnabled('rateLimit.enabled');

    container.addSectionComponents(section =>
        section
            .addTextDisplayComponents(td => td.setContent(
                '**🎚️ Параметри**\n' +
                '> Оберіть параметр, щоб змінити значення.\n' +
                `> Обмеження команд: ${rateLimitEnabled ? '✅ увімкнено' : '❌ вимкнено'}`
            ))
            .setButtonAccessory(button =>
                button
                    .setCustomId(CUSTOM_ID.rateLimitToggle)
                    .setLabel(rateLimitEnabled ? 'Вимкнути' : 'Увімкнути')
                    .setEmoji({ name: rateLimitEnabled ? '🔕' : '🔔' })
                    .setStyle(rateLimitEnabled ? ButtonStyle.Danger : ButtonStyle.Success))
    );

    container.addActionRowComponents(ar =>
        ar.addComponents(new StringSelectMenuBuilder()
            .setCustomId(CUSTOM_ID.numberPick)
            .setPlaceholder('Змінити числовий параметр')
            .addOptions(settingsService.NUMBERS.map(number => ({
                label: truncate(number.label, 100),
                description: truncate(`зараз: ${settingsService.get(number.path)} ${number.unit}`, 100),
                value: number.path,
            }))))
    );
}

function buildPanel(interaction, tab) {
    const container = createBaseContainer(interaction, tab);

    if (tab === 'channels') {
        addChannelsContent(container, interaction.guild);
    } else if (tab === 'ghost') {
        addGhostPingContent(container, interaction.guild);
    } else if (tab === 'params') {
        addParamsContent(container);
    } else {
        addFeaturesContent(container);
    }

    return withFooter(container);
}

function validateNumber(pathStr, value) {
    const numberDef = settingsService.findNumber(pathStr);
    if (!numberDef) return 'Невідомий параметр.';

    if (value < numberDef.min || value > numberDef.max) {
        return `Значення має бути від ${numberDef.min} до ${numberDef.max} ${numberDef.unit}.`;
    }

    if (pathStr === 'leveling.baseXpMin') {
        const max = settingsService.get('leveling.baseXpMax', 25);
        if (value > max) return `Мінімум не може бути більшим за максимум (${max} XP).`;
    }

    if (pathStr === 'leveling.baseXpMax') {
        const min = settingsService.get('leveling.baseXpMin', 15);
        if (value < min) return `Максимум не може бути меншим за мінімум (${min} XP).`;
    }

    return null;
}

async function showNumberModal(interaction, pathStr) {
    const numberDef = settingsService.findNumber(pathStr);
    if (!numberDef) {
        return replyEphemeral(interaction, '❌ Невідомий параметр.');
    }

    const current = settingsService.get(numberDef.path);
    const currentValue = current === undefined || current === null ? '—' : current;

    const modal = new ModalBuilder()
        .setCustomId(`${CUSTOM_ID.modal}${numberDef.path}`)
        .setTitle(truncate(`Змінити: ${numberDef.label}`, 45));

    // New modal layout (Components V2): text display + label-wrapped input
    modal.addTextDisplayComponents(td => td.setContent(
        `**${numberDef.label}**\n` +
        `> Діапазон: \`${numberDef.min}\`–\`${numberDef.max}\` ${numberDef.unit}\n` +
        `> Зараз: \`${currentValue}\` ${numberDef.unit}`
    ));

    modal.addLabelComponents(label =>
        label
            .setLabel(truncate(numberDef.label, 45))
            .setDescription(truncate(`Від ${numberDef.min} до ${numberDef.max} ${numberDef.unit}`, 100))
            .setTextInputComponent(input =>
                input
                    .setCustomId(CUSTOM_ID.modalInput)
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder(truncate(`Від ${numberDef.min} до ${numberDef.max} ${numberDef.unit}`, 100))
                    .setValue(current === undefined || current === null ? '' : String(current))
                    .setMaxLength(6)
                    .setRequired(true)
            )
    );

    return interaction.showModal(modal);
}

async function handleButton(interaction, customId) {
    if (customId.startsWith(CUSTOM_ID.tab)) {
        const tab = customId.slice(CUSTOM_ID.tab.length);
        return updatePanel(interaction, isTab(tab) ? tab : 'features');
    }

    if (customId === CUSTOM_ID.ghostToggle) {
        const result = await settingsService.toggleFeature('ghostPing');
        await settingsService.logChange(interaction.guild, interaction.user, {
            path: 'features.ghostPing',
            label: 'Ghost Ping',
            oldValue: result.oldValue,
            newValue: result.newValue,
        });
        return updatePanel(interaction, 'ghost');
    }

    if (customId === CUSTOM_ID.rateLimitToggle) {
        const toggleDef = settingsService.findToggle('rateLimit.enabled');
        const result = await settingsService.toggle('rateLimit.enabled');
        await settingsService.logChange(interaction.guild, interaction.user, {
            path: 'rateLimit.enabled',
            label: toggleDef?.label || 'Обмеження швидкості команд',
            oldValue: result.oldValue,
            newValue: result.newValue,
        });
        return updatePanel(interaction, 'params');
    }

    return replyEphemeral(interaction, '❌ Невідома дія.');
}

async function handleStringSelect(interaction, customId) {
    if (customId === CUSTOM_ID.featureToggle) {
        const feature = settingsService.findFeature(interaction.values[0]);
        if (!feature) return replyEphemeral(interaction, '❌ Невідома функція.');

        const result = await settingsService.toggleFeature(feature.key);
        await settingsService.logChange(interaction.guild, interaction.user, {
            path: `features.${feature.key}`,
            label: feature.label,
            oldValue: result.oldValue,
            newValue: result.newValue,
        });
        return updatePanel(interaction, 'features');
    }

    if (customId === CUSTOM_ID.channelPick) {
        const channelDef = settingsService.findChannel(interaction.values[0]);
        if (!channelDef) return replyEphemeral(interaction, '❌ Невідоме налаштування каналу.');

        return interaction.update({
            components: [buildChannelPicker(interaction, channelDef)],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    if (customId === CUSTOM_ID.ghostRemove) {
        const channelId = interaction.values[0];
        const result = await settingsService.removeGhostPingChannel(channelId);

        if (!result.missing) {
            await settingsService.logChange(interaction.guild, interaction.user, {
                path: settingsService.GHOST_PING_PATH,
                label: 'Канали Ghost Ping',
                oldValue: result.oldValue,
                newValue: result.newValue,
            });
        }
        return updatePanel(interaction, 'ghost');
    }

    if (customId === CUSTOM_ID.numberPick) {
        return showNumberModal(interaction, interaction.values[0]);
    }

    return replyEphemeral(interaction, '❌ Невідома дія.');
}

async function handleChannelSelect(interaction, customId) {
    if (customId === CUSTOM_ID.ghostAdd) {
        const channelId = interaction.values[0];
        const result = await settingsService.addGhostPingChannel(channelId);

        if (!result.alreadyExists) {
            await settingsService.logChange(interaction.guild, interaction.user, {
                path: settingsService.GHOST_PING_PATH,
                label: 'Канали Ghost Ping',
                oldValue: result.oldValue,
                newValue: result.newValue,
            });
        }
        return updatePanel(interaction, 'ghost');
    }

    if (customId.startsWith(CUSTOM_ID.channelSet)) {
        const channelDef = settingsService.findChannel(customId.slice(CUSTOM_ID.channelSet.length));
        if (!channelDef) return replyEphemeral(interaction, '❌ Невідоме налаштування каналу.');

        const result = await settingsService.update(channelDef.path, interaction.values[0]);
        await settingsService.logChange(interaction.guild, interaction.user, {
            path: channelDef.path,
            label: channelDef.label,
            oldValue: result.oldValue,
            newValue: result.newValue,
        });
        return updatePanel(interaction, 'channels');
    }

    return replyEphemeral(interaction, '❌ Невідома дія.');
}

async function handleModal(interaction, customId) {
    const pathStr = customId.slice(CUSTOM_ID.modal.length);
    const numberDef = settingsService.findNumber(pathStr);
    if (!numberDef) return replyEphemeral(interaction, '❌ Невідомий параметр.');

    const raw = interaction.fields.getTextInputValue(CUSTOM_ID.modalInput).trim().replace(',', '.');
    const parsed = Number(raw);

    if (!raw || !Number.isInteger(parsed)) {
        return replyEphemeral(interaction, '❌ Введіть ціле число.');
    }

    const validationError = validateNumber(numberDef.path, parsed);
    if (validationError) {
        return replyEphemeral(interaction, `❌ ${validationError}`);
    }

    const result = await settingsService.update(numberDef.path, parsed);
    await settingsService.logChange(interaction.guild, interaction.user, {
        path: numberDef.path,
        label: numberDef.label,
        oldValue: result.oldValue,
        newValue: result.newValue,
    });

    return replyEphemeral(
        interaction,
        `✅ **${numberDef.label}**: ${result.oldValue} → **${parsed}** ${numberDef.unit}`
    );
}

/**
 * Handles every `settings_*` component/modal interaction (routed from events/interactionCreate.js).
 */
async function handleInteraction(interaction) {
    if (!hasAdminAccess(interaction)) {
        return replyEphemeral(interaction, '❌ Керування налаштуваннями доступне лише адміністраторам.');
    }

    const customId = interaction.customId || '';

    if (interaction.isButton()) return handleButton(interaction, customId);
    if (interaction.isStringSelectMenu()) return handleStringSelect(interaction, customId);
    if (interaction.isChannelSelectMenu()) return handleChannelSelect(interaction, customId);
    if (interaction.isModalSubmit()) return handleModal(interaction, customId);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('settings')
        .setDescription('Налаштування бота: функції, канали, Ghost Ping та параметри')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .setContexts(InteractionContextType.Guild),

    execute: async (interaction) => {
        if (!hasAdminAccess(interaction)) {
            return replyEphemeral(interaction, '❌ Керування налаштуваннями доступне лише адміністраторам.');
        }

        return interaction.reply({
            components: [buildPanel(interaction, 'features')],
            flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
        });
    },

    handleInteraction,
    buildPanel,
    buildChannelPicker,
};
