const fs = require('fs');
const path = require('path');
const Logger = require('../utils/logger');

// Config is the single source of truth for runtime settings.
// CONFIG_PATH can point to a writable location (e.g. a Coolify volume).
const CONFIG_PATH = process.env.CONFIG_PATH
    ? path.resolve(process.env.CONFIG_PATH)
    : path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction

const BACKUP_PATH = `${CONFIG_PATH}.bak`;
const TMP_PATH = `${CONFIG_PATH}.tmp`;

// Keep one shared object: this is the same reference returned by require('../config.json'),
// so modules that cache the config (index.js, utils/userCache.js, ...) see changes immediately.
// Modules that re-read the file (events/guildEvents.js, services/*) see them after persisting.
let config;
try {
    config = require(CONFIG_PATH); // njsscan-ignore: node_require_non_literal
} catch (error) {
    console.error('[Settings] Failed to load config.json:', error.message);
    config = {};
}

const GHOST_PING_PATH = 'ghostPingChannels';
const MAX_GHOST_PING_CHANNELS = 25;

// Feature toggles shown in /settings.
// `defaultEnabled` mirrors how each feature is interpreted in the code when the key is missing.
const FEATURES = [
    {
        key: 'ghostPing',
        label: 'Ghost Ping',
        description: 'Пінг нового учасника з одразу видаленим повідомленням',
        defaultEnabled: true,
    },
    {
        key: 'leveling',
        label: 'Система рівнів',
        description: 'XP за повідомлення та голосовий час',
        defaultEnabled: false,
    },
    {
        key: 'inviteLogging',
        label: 'Логування інвайтів',
        description: 'Логи створення та використання інвайтів',
        defaultEnabled: true,
    },
    {
        key: 'boosterRoles',
        label: 'Ролі бустерів',
        description: 'Кольорові ролі для бустерів сервера',
        defaultEnabled: false,
    },
    {
        key: 'newYearGreeting',
        label: 'Новорічне привітання',
        description: 'Привітання та новорічна роль у святковий період',
        defaultEnabled: false,
    },
    {
        key: 'memeModeration',
        label: 'Модерація мемів',
        description: 'Видалення текстових повідомлень у каналі мемів',
        defaultEnabled: false,
    },
    {
        key: 'associationGame',
        label: 'Гра в асоціації',
        description: 'Перевірка слів у каналі асоціацій',
        defaultEnabled: false,
    },
    {
        key: 'twitchStreamNotifications',
        label: 'Twitch-сповіщення',
        description: 'Анонси стрімів учасників у каналі Twitch',
        defaultEnabled: true,
    },
];

// Channel settings shown in /settings. `path` is a dot-path inside config.json.
const CHANNELS = [
    { path: 'channels.commandsAllowed', label: 'Канал для команд' },
    { path: 'channels.commandLogs', label: 'Логи команд' },
    { path: 'channels.serverLogs', label: 'Логи сервера' },
    { path: 'channels.memberCount', label: 'Канал з кількістю учасників' },
    { path: 'channels.meme', label: 'Канал мемів' },
    { path: 'channels.countingChannelId', label: 'Канал лічильника' },
    { path: 'channels.associationChannelId', label: 'Канал асоціацій' },
    { path: 'channels.twitchStreams', label: 'Канал Twitch-сповіщень' },
    { path: 'channels.birthday', label: 'Канал днів народження' },
    { path: 'channels.offers', label: 'Канал пропозицій' },
    { path: 'channels.reports', label: 'Канал скарг' },
    { path: 'leveling.levelUpChannelId', label: 'Канал повідомлень про рівень' },
];

// Numeric settings shown in /settings.
const NUMBERS = [
    { path: 'leveling.xpCooldown', label: 'Кулдаун XP', unit: 'сек', min: 0, max: 3600 },
    { path: 'leveling.baseXpMin', label: 'Мінімум XP за повідомлення', unit: 'XP', min: 1, max: 200 },
    { path: 'leveling.baseXpMax', label: 'Максимум XP за повідомлення', unit: 'XP', min: 1, max: 200 },
    { path: 'leveling.lengthBonusPerChars', label: 'Символів на +1 XP', unit: 'симв.', min: 1, max: 500 },
    { path: 'leveling.maxLengthBonus', label: 'Макс. бонус за довжину', unit: 'XP', min: 0, max: 500 },
    { path: 'rateLimit.maxCommands', label: 'Команд за вікно', unit: 'шт.', min: 1, max: 100 },
    { path: 'rateLimit.windowSeconds', label: 'Вікно ліміту команд', unit: 'сек', min: 1, max: 3600 },
];

// Simple boolean settings that are not features.
const TOGGLES = [
    { path: 'rateLimit.enabled', label: 'Обмеження швидкості команд' },
];

const ALLOWED_PATHS = new Set([
    ...FEATURES.map(feature => `features.${feature.key}`),
    ...CHANNELS.map(channel => channel.path),
    ...NUMBERS.map(number => number.path),
    ...TOGGLES.map(toggle => toggle.path),
    GHOST_PING_PATH,
]);

function getConfig() {
    return config;
}

function isAllowed(pathStr) {
    return ALLOWED_PATHS.has(pathStr);
}

function get(pathStr, fallback) {
    const parts = String(pathStr).split('.');
    let node = config;

    for (const part of parts) {
        if (node === null || typeof node !== 'object' || !(part in node)) {
            return fallback;
        }
        node = node[part];
    }

    return node === undefined ? fallback : node;
}

function setIn(target, pathStr, value) {
    const parts = String(pathStr).split('.');
    let node = target;

    for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i];
        if (node[part] === null || typeof node[part] !== 'object' || Array.isArray(node[part])) {
            node[part] = {};
        }
        node = node[part];
    }

    node[parts[parts.length - 1]] = value;
}

function findFeature(pathOrKey) {
    const key = String(pathOrKey).replace(/^features\./, '');
    return FEATURES.find(feature => feature.key === key) || null;
}

function findChannel(pathStr) {
    return CHANNELS.find(channel => channel.path === pathStr) || null;
}

function findNumber(pathStr) {
    return NUMBERS.find(number => number.path === pathStr) || null;
}

function findToggle(pathStr) {
    return TOGGLES.find(toggle => toggle.path === pathStr) || null;
}

function isFeatureEnabled(pathOrKey) {
    const feature = findFeature(pathOrKey);
    if (!feature) return false;

    const value = get(`features.${feature.key}`);
    if (value === undefined) {
        return feature.defaultEnabled;
    }
    return value !== false;
}

function isEnabled(pathStr) {
    const value = get(pathStr);
    return value === undefined ? false : value !== false;
}

function describeValue(pathStr, value) {
    if (findChannel(pathStr)) {
        return value ? `<#${value}>` : '*не налаштовано*';
    }

    if (pathStr === GHOST_PING_PATH) {
        if (!Array.isArray(value) || value.length === 0) return '*список порожній*';
        return value.map(channelId => `<#${channelId}>`).join(', ');
    }

    const number = findNumber(pathStr);
    if (number) {
        return `${value} ${number.unit}`.trim();
    }

    const feature = findFeature(pathStr);
    if (feature) {
        const enabled = value === undefined ? feature.defaultEnabled : value !== false;
        return enabled ? '✅ увімкнено' : '❌ вимкнено';
    }

    if (typeof value === 'boolean') {
        return value ? '✅ увімкнено' : '❌ вимкнено';
    }

    return value === undefined || value === null ? '*не задано*' : String(value);
}

// Writes are serialized so concurrent edits cannot interleave.
let persistChain = Promise.resolve();

async function writeConfigFile() {
    const json = `${JSON.stringify(config, null, 4)}\n`;

    try {
        await fs.promises.copyFile(CONFIG_PATH, BACKUP_PATH).catch(() => null);
        await fs.promises.writeFile(TMP_PATH, json, 'utf8');
        await fs.promises.rename(TMP_PATH, CONFIG_PATH);
    } catch (error) {
        // rename() may be rejected on some filesystems, fall back to a direct write
        await fs.promises.writeFile(CONFIG_PATH, json, 'utf8');
    }
}

function persist() {
    persistChain = persistChain.then(writeConfigFile, writeConfigFile);
    return persistChain;
}

/**
 * Update a whitelisted setting and persist config.json.
 * Rolls the in-memory value back when persisting fails, so memory and disk stay in sync.
 */
async function update(pathStr, value) {
    if (!isAllowed(pathStr)) {
        throw new Error(`Невідоме налаштування: ${pathStr}`);
    }

    const oldValue = get(pathStr, null);
    setIn(config, pathStr, value);

    try {
        await persist();
    } catch (error) {
        setIn(config, pathStr, oldValue === null ? undefined : oldValue);
        console.error('[Settings] Failed to persist config.json:', error);
        throw new Error('Не вдалося зберегти config.json');
    }

    return { path: pathStr, oldValue, newValue: value };
}

async function toggleFeature(key) {
    const feature = findFeature(key);
    if (!feature) {
        throw new Error(`Невідома функція: ${key}`);
    }

    return update(`features.${feature.key}`, !isFeatureEnabled(feature.key));
}

async function toggle(pathStr) {
    if (!isAllowed(pathStr)) {
        throw new Error(`Невідоме налаштування: ${pathStr}`);
    }

    return update(pathStr, !isEnabled(pathStr));
}

async function addGhostPingChannel(channelId) {
    const channels = get(GHOST_PING_PATH, []);

    if (!Array.isArray(channels)) {
        throw new Error('ghostPingChannels має бути списком');
    }
    if (channels.includes(channelId)) {
        return { path: GHOST_PING_PATH, oldValue: channels, newValue: channels, alreadyExists: true };
    }
    if (channels.length >= MAX_GHOST_PING_CHANNELS) {
        throw new Error(`Можна додати не більше ${MAX_GHOST_PING_CHANNELS} каналів`);
    }

    const next = [...channels, channelId];
    const result = await update(GHOST_PING_PATH, next);
    return { ...result, alreadyExists: false };
}

async function removeGhostPingChannel(channelId) {
    const channels = get(GHOST_PING_PATH, []);

    if (!Array.isArray(channels) || !channels.includes(channelId)) {
        return { path: GHOST_PING_PATH, oldValue: channels, newValue: channels, missing: true };
    }

    const next = channels.filter(id => id !== channelId);
    const result = await update(GHOST_PING_PATH, next);
    return { ...result, missing: false };
}

/**
 * Write an audit entry about a settings change to the server logs channel.
 */
async function logChange(guild, actor, change) {
    if (!guild || !change) return;

    try {
        await Logger.log(
            guild,
            '⚙️ Змінено налаштування',
            `<@${actor.id}> змінив(ла) **${change.label || change.path}**`,
            0x5865F2,
            [
                {
                    name: 'Було',
                    value: String(describeValue(change.path, change.oldValue)).slice(0, 1024),
                    inline: true,
                },
                {
                    name: 'Стало',
                    value: String(describeValue(change.path, change.newValue)).slice(0, 1024),
                    inline: true,
                },
                {
                    name: 'Параметр',
                    value: `\`${change.path}\``,
                    inline: false,
                },
            ],
            { channelId: get('channels.serverLogs') }
        );
    } catch (error) {
        console.error('[Settings] Failed to write audit log:', error);
    }
}

module.exports = {
    CONFIG_PATH,
    GHOST_PING_PATH,
    MAX_GHOST_PING_CHANNELS,
    FEATURES,
    CHANNELS,
    NUMBERS,
    TOGGLES,
    getConfig,
    get,
    update,
    toggle,
    toggleFeature,
    isFeatureEnabled,
    isEnabled,
    isAllowed,
    findFeature,
    findChannel,
    findNumber,
    findToggle,
    describeValue,
    addGhostPingChannel,
    removeGhostPingChannel,
    logChange,
};
