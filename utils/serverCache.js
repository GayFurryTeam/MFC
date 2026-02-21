/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');

// Cache file path
const CACHE_FILE = path.join(__dirname, '../data/serverCache.json');

// In-memory cache
let serverCache = new Map();
let saveTimeout = null;

function getConfig() {
    try {
        return require('../config.json');
    } catch {
        return { cache: { maxServers: 500, ttlHours: 168 } };
    }
}

// Load cache from file on startup (sync for initial load)
function loadCache() {
    try {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        if (fsSync.existsSync(CACHE_FILE)) {
            // eslint-disable-next-line security/detect-non-literal-fs-filename
            const data = JSON.parse(fsSync.readFileSync(CACHE_FILE, 'utf-8'));
            serverCache = new Map(Object.entries(data));
            cleanExpiredEntries();
        }
    } catch (error) {
        console.error('Failed to load server cache:', error);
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
            const data = Object.fromEntries(serverCache);
            // eslint-disable-next-line security/detect-non-literal-fs-filename
            await fs.writeFile(CACHE_FILE, JSON.stringify(data, null, 2));
        } catch (error) {
            console.error('Failed to save server cache:', error);
        }
    }, 1000);
}

// Clean expired entries and enforce size limit
function cleanExpiredEntries() {
    const config = getConfig();
    const ttlMs = (config.cache?.ttlHours || 168) * 60 * 60 * 1000;
    const maxSize = config.cache?.maxServers || 500;
    const now = Date.now();

    // Remove expired entries
    for (const [key, value] of serverCache.entries()) {
        if (now - (value.cachedAt || 0) > ttlMs) {
            serverCache.delete(key);
        }
    }

    // Enforce max size (remove oldest entries)
    if (serverCache.size > maxSize) {
        const entries = Array.from(serverCache.entries())
            .sort((a, b) => (a[1].cachedAt || 0) - (b[1].cachedAt || 0));

        const toRemove = entries.slice(0, serverCache.size - maxSize);
        for (const [key] of toRemove) {
            serverCache.delete(key);
        }
    }
}

// Get cached server by ID
function getCachedServer(guildId) {
    const server = serverCache.get(guildId);
    if (!server) return null;

    const config = getConfig();
    const ttlMs = (config.cache?.ttlHours || 168) * 60 * 60 * 1000;
    if (Date.now() - (server.cachedAt || 0) > ttlMs) {
        serverCache.delete(guildId);
        return null;
    }

    return server;
}

// Cache a server
function cacheServer(guildData) {
    if (!guildData || !guildData.id) return;

    cleanExpiredEntries();

    serverCache.set(guildData.id, {
        ...guildData,
        cachedAt: Date.now()
    });
    saveCache();
}

// Get all cached servers for autocomplete
function getCachedServers() {
    return Array.from(serverCache.values());
}

// Search cached servers by name or ID
function searchCachedServers(query) {
    const lowerQuery = query.toLowerCase();
    return getCachedServers().filter(server =>
        server.name?.toLowerCase().includes(lowerQuery) ||
        server.id?.includes(query)
    );
}

// Fetch server by invite code
async function fetchServerByInvite(client, inviteCode) {
    try {
        // Extract invite code from URL if needed
        const code = inviteCode.replace(/^(https?:\/\/)?(discord\.gg\/|discord\.com\/invite\/)/i, '');

        const response = await fetch(`https://discord.com/api/v10/invites/${code}?with_counts=true&with_expiration=true`, {
            headers: { 'Authorization': `Bot ${client.token}` }
        });

        if (response.ok) {
            const invite = await response.json();
            if (invite.guild) {
                const guildData = {
                    id: invite.guild.id,
                    name: invite.guild.name,
                    icon: invite.guild.icon,
                    splash: invite.guild.splash,
                    banner: invite.guild.banner,
                    description: invite.guild.description,
                    features: invite.guild.features || [],
                    verificationLevel: invite.guild.verification_level,
                    vanityUrlCode: invite.guild.vanity_url_code,
                    premiumSubscriptionCount: invite.guild.premium_subscription_count,
                    approximateMemberCount: invite.approximate_member_count,
                    approximatePresenceCount: invite.approximate_presence_count,
                    inviteCode: code
                };
                cacheServer(guildData);
                return guildData;
            }
        }
    } catch (error) {
        console.error('Failed to fetch server by invite:', error);
    }
    return null;
}

// Fetch server by ID (guild preview - only works for discoverable servers)
async function fetchServerById(client, guildId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/guilds/${guildId}/preview`, {
            headers: { 'Authorization': `Bot ${client.token}` }
        });

        if (response.ok) {
            const preview = await response.json();
            const guildData = {
                id: preview.id,
                name: preview.name,
                icon: preview.icon,
                splash: preview.splash,
                description: preview.description,
                features: preview.features || [],
                approximateMemberCount: preview.approximate_member_count,
                approximatePresenceCount: preview.approximate_presence_count,
                emojis: preview.emojis?.length || 0,
                stickers: preview.stickers?.length || 0
            };
            cacheServer(guildData);
            return guildData;
        }
    } catch (error) {
        console.error('Failed to fetch server by ID:', error);
    }

    // Return cached version if API fails
    return getCachedServer(guildId);
}

// Initialize cache on load
loadCache();

module.exports = {
    getCachedServer,
    cacheServer,
    getCachedServers,
    searchCachedServers,
    fetchServerByInvite,
    fetchServerById,
    loadCache,
    saveCache
};
