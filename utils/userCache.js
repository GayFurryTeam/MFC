/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');

// Cache file path
const CACHE_FILE = path.join(__dirname, '../data/userCache.json');

// In-memory cache
let userCache = new Map();
let saveTimeout = null;

function getConfig() {
    try {
        return require('../config.json');
    } catch {
        return { cache: { maxUsers: 1000, ttlHours: 168 } };
    }
}

// Load cache from file on startup (sync for initial load)
function loadCache() {
    try {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        if (fsSync.existsSync(CACHE_FILE)) {
            // eslint-disable-next-line security/detect-non-literal-fs-filename
            const data = JSON.parse(fsSync.readFileSync(CACHE_FILE, 'utf-8'));
            userCache = new Map(Object.entries(data));
            cleanExpiredEntries();
        }
    } catch (error) {
        console.error('Failed to load user cache:', error);
    }
}

// Save cache to file (async, debounced)
async function saveCache() {
    if (saveTimeout) clearTimeout(saveTimeout);

    saveTimeout = setTimeout(async () => {
        try {
            const dir = path.dirname(CACHE_FILE);
            // eslint-disable-next-line security/detect-non-literal-fs-filename
            if (!fsSync.existsSync(dir)) {
                // eslint-disable-next-line security/detect-non-literal-fs-filename
                await fs.mkdir(dir, { recursive: true });
            }
            const data = Object.fromEntries(userCache);
            // eslint-disable-next-line security/detect-non-literal-fs-filename
            await fs.writeFile(CACHE_FILE, JSON.stringify(data, null, 2));
        } catch (error) {
            console.error('Failed to save user cache:', error);
        }
    }, 1000); // Debounce 1 second
}

// Clean expired entries and enforce size limit
function cleanExpiredEntries() {
    const config = getConfig();
    const ttlMs = (config.cache?.ttlHours || 168) * 60 * 60 * 1000;
    const maxSize = config.cache?.maxUsers || 1000;
    const now = Date.now();

    // Remove expired entries
    for (const [key, value] of userCache.entries()) {
        if (now - (value.cachedAt || 0) > ttlMs) {
            userCache.delete(key);
        }
    }

    // Enforce max size (remove oldest entries)
    if (userCache.size > maxSize) {
        const entries = Array.from(userCache.entries())
            .sort((a, b) => (a[1].cachedAt || 0) - (b[1].cachedAt || 0));

        const toRemove = entries.slice(0, userCache.size - maxSize);
        for (const [key] of toRemove) {
            userCache.delete(key);
        }
    }
}

// Get cached user by ID
function getCachedUser(userId) {
    const user = userCache.get(userId);
    if (!user) return null;

    // Check if expired
    const config = getConfig();
    const ttlMs = (config.cache?.ttlHours || 168) * 60 * 60 * 1000;
    if (Date.now() - (user.cachedAt || 0) > ttlMs) {
        userCache.delete(userId);
        return null;
    }

    return user;
}

// Cache a user
function cacheUser(userData) {
    if (!userData || !userData.id) return;

    cleanExpiredEntries();

    userCache.set(userData.id, {
        id: userData.id,
        username: userData.username,
        globalName: userData.globalName || userData.global_name,
        discriminator: userData.discriminator,
        avatar: userData.avatar,
        banner: userData.banner,
        accentColor: userData.accentColor || userData.accent_color,
        bot: userData.bot || false,
        cachedAt: Date.now()
    });
    saveCache();
}

// Get all cached users for autocomplete
function getCachedUsers() {
    return Array.from(userCache.values());
}

// Search cached users by name or ID
function searchCachedUsers(query) {
    const lowerQuery = query.toLowerCase();
    return getCachedUsers().filter(user =>
        user.username?.toLowerCase().includes(lowerQuery) ||
        user.globalName?.toLowerCase().includes(lowerQuery) ||
        user.id?.includes(query)
    );
}

// Fetch user by ID from Discord API
async function fetchUserById(client, userId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/users/${userId}`, {
            headers: { 'Authorization': `Bot ${client.token}` }
        });

        if (response.ok) {
            const userData = await response.json();
            cacheUser(userData);
            return {
                id: userData.id,
                username: userData.username,
                globalName: userData.global_name,
                discriminator: userData.discriminator,
                avatar: userData.avatar,
                banner: userData.banner,
                accentColor: userData.accent_color,
                bot: userData.bot || false,
                clan: userData.clan || null,
                fromCache: false
            };
        }
    } catch (error) {
        console.error('Failed to fetch user by ID:', error);
    }

    // Return cached version if API fails
    const cached = getCachedUser(userId);
    if (cached) {
        return { ...cached, fromCache: true };
    }
    return null;
}

// Get user avatar URL
function getUserAvatarURL(user, size = 256) {
    if (!user.avatar) {
        const defaultIndex = user.discriminator === '0'
            ? (BigInt(user.id) >> 22n) % 6n
            : parseInt(user.discriminator) % 5;
        return `https://cdn.discordapp.com/embed/avatars/${defaultIndex}.png`;
    }
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=${size}`;
}

// Get user banner URL
function getUserBannerURL(user, size = 1024) {
    if (!user.banner) return null;
    const ext = user.banner.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${ext}?size=${size}`;
}

// Initialize cache on load
loadCache();

module.exports = {
    getCachedUser,
    cacheUser,
    getCachedUsers,
    searchCachedUsers,
    fetchUserById,
    getUserAvatarURL,
    getUserBannerURL,
    loadCache,
    saveCache
};
