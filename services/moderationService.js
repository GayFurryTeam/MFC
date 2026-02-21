/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');
const Logger = require('../utils/logger');
const db = require('../db');

const UKRAINIAN_WORD_REGEX = /^[а-яА-ЯіїєґІЇЄҐ']+$/;

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        console.error('Failed to load config:', error);
        return { features: { memeModeration: true, associationGame: true } }; // Default to true
    }
}

async function init() {
    try {
        await db.query(`
            CREATE TABLE IF NOT EXISTS url_blacklist (
                url TEXT PRIMARY KEY,
                added_by TEXT,
                added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await db.query('ALTER TABLE url_blacklist ENABLE ROW LEVEL SECURITY');
    } catch (error) {
        console.error('Failed to initialize URL blacklist table:', error);
    }
}

async function addToBlacklist(url, addedBy) {
    try {
        await db.query(
            'INSERT INTO url_blacklist (url, added_by) VALUES ($1, $2) ON CONFLICT (url) DO NOTHING',
            [url, addedBy]
        );
        return true;
    } catch (error) {
        console.error('Error adding to blacklist:', error);
        return false;
    }
}

async function removeFromBlacklist(url) {
    try {
        const res = await db.query('DELETE FROM url_blacklist WHERE url = $1', [url]);
        return res.rowCount > 0;
    } catch (error) {
        console.error('Error removing from blacklist:', error);
        return false;
    }
}

async function getBlacklist() {
    try {
        const res = await db.query('SELECT * FROM url_blacklist ORDER BY added_at DESC');
        return res.rows;
    } catch (error) {
        console.error('Error fetching blacklist:', error);
        return [];
    }
}

/**
 * Moderates the meme channel.
 * @param {import('discord.js').Message} message 
 * @returns {Promise<boolean>} true if message was deleted
 */
async function moderateMemeChannel(message) {
    const config = getConfig();
    if (!config.features.memeModeration) return false;

    const memeChannelId = config.channels?.meme;
    if (message.channel.id !== memeChannelId) return false;

    // Exempt moderators
    if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

    if (message.attachments.size === 0) {
        try {
            await message.delete();
            await message.author.send('У каналі мемів дозволено надсилати лише зображення/відео. Якщо хочете обговорити мем, будь ласка, створіть гілку.')
                .catch(err => {
                    if (err.code !== 50007 && err.code !== 40003) console.error('Failed to DM user:', err);
                });

            await Logger.log(
                message.guild,
                'Авто-модерація: Канал мемів',
                `Повідомлення від <@${message.author.id}> було видалено в каналі <#${message.channel.id}>.`,
                0xFFA500, // Orange
                [
                    { name: 'Автор', value: `${message.author.tag} (${message.author.id})`, inline: true },
                    { name: 'Причина', value: 'Текст у каналі мемів (дозволені тільки вкладення)' },
                    { name: 'Вміст', value: message.content || '[Без тексту]' }
                ]
            );
            return true;
        } catch (error) {
            if (error.code !== 10008) {
                console.error('Failed to moderate meme channel:', error);
            }
        }
    }
    return false;
}

/**
 * Moderates the association game channel.
 * @param {import('discord.js').Message} message 
 * @returns {Promise<boolean>} true if message was deleted
 */
async function moderateAssociationGame(message) {
    const config = getConfig();
    console.log('[AssociationGame] Feature enabled:', config.features.associationGame);
    if (!config.features.associationGame) return false;

    const associationChannelId = config.channels?.associationChannelId;
    console.log('[AssociationGame] Channel check:', { messageChannel: message.channel.id, configChannel: associationChannelId });
    if (!associationChannelId || message.channel.id !== associationChannelId) return false;

    console.log('[AssociationGame] Passed channel check, processing message...');

    // Exempt moderators
    if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
        console.log('[AssociationGame] User is moderator, skipping');
        return false;
    }

    const content = message.content.trim();
    const isValid = UKRAINIAN_WORD_REGEX.test(content);
    console.log('[AssociationGame] Content validation:', { content, isValid });

    if (!isValid) {
        try {
            await message.delete();
            await message.author.send('У грі в асоціації дозволено писати лише одне слово українською мовою без спецсимволів та цифр.')
                .catch(err => {
                    if (err.code !== 50007 && err.code !== 40003) console.error('Failed to DM user:', err);
                });

            await Logger.log(
                message.guild,
                'Авто-модерація: Гра в асоціації',
                `Повідомлення від <@${message.author.id}> було видалено в каналі <#${message.channel.id}>.`,
                0xFFA500, // Orange
                [
                    { name: 'Автор', value: `${message.author.tag} (${message.author.id})`, inline: true },
                    { name: 'Причина', value: 'Некоректне слово (дозволено лише одне слово кирилицею)' },
                    { name: 'Вміст', value: content }
                ]
            );
            return true;
        } catch (error) {
            if (error.code !== 10008) {
                console.error('Failed to moderate association game:', error);
            }
        }
    }
    return false;
}

const LINK_REGEX = /(?:https?:\/\/?)?(\S*@)?[\\a-z0-9_\-\.\%]*[a-z0-9_\-%]+(\.|%2e)[a-z(%[a-z0-9\])]{2,}/i;

/**
 * Moderates edited messages for links.
 * @param {import('discord.js').Message} message 
 * @returns {Promise<boolean>} true if message was deleted
 */
async function moderateEditedMessage(message) {
    if (message.author.bot) return false;

    // Exempt moderators
    if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

    const content = message.content || '';

    // Check against blacklist
    const blacklist = await getBlacklist();
    const isBlacklisted = blacklist.some(entry => content.includes(entry.url));

    if (isBlacklisted) {
        try {
            await message.delete();

            await Logger.log(
                message.guild,
                'Авто-модерація: Чорний список посилань',
                `Відредаговане повідомлення від <@${message.author.id}> було видалено, оскільки містило заборонене посилання.`,
                0xFF0000, // Red
                [
                    { name: 'Автор', value: `${message.author.tag} (${message.author.id})`, inline: true },
                    { name: 'Канал', value: `<#${message.channel.id}>`, inline: true },
                    { name: 'Вміст', value: content }
                ]
            );
            return true;
        } catch (error) {
            if (error.code !== 10008) {
                console.error('Failed to moderate edited message:', error);
            }
        }
    }
    return false;
}

module.exports = {
    moderateMemeChannel,
    moderateAssociationGame,
    moderateEditedMessage,
    init,
    addToBlacklist,
    removeFromBlacklist,
    getBlacklist
};
