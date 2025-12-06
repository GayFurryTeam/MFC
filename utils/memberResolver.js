/**
 * Member Resolver Utility
 * Resolves members by partial username, display name, or ID
 */

/**
 * Resolves members from a partial query
 * @param {import('discord.js').Guild} guild - Discord guild
 * @param {string} query - Partial username, display name, or ID
 * @param {number} limit - Maximum results (default: 25 for autocomplete)
 * @returns {Promise<import('discord.js').GuildMember[]>} Matching members
 */
async function resolveMembers(guild, query, limit = 25) {
    if (!query || query.length === 0) {
        // Return first members from cache
        return [...guild.members.cache.values()].slice(0, limit);
    }

    const lowerQuery = query.toLowerCase().trim();

    // Check if it's a user ID
    if (/^\d{17,19}$/.test(query)) {
        try {
            const member = await guild.members.fetch(query).catch(() => null);
            return member ? [member] : [];
        } catch {
            return [];
        }
    }

    // Check if it's a mention
    const mentionMatch = query.match(/^<@!?(\d{17,19})>$/);
    if (mentionMatch) {
        try {
            const member = await guild.members.fetch(mentionMatch[1]).catch(() => null);
            return member ? [member] : [];
        } catch {
            return [];
        }
    }

    // Search by username or display name (partial match)
    const results = [];

    // First, try to fetch if cache is small
    if (guild.members.cache.size < guild.memberCount && guild.memberCount <= 1000) {
        try {
            await guild.members.fetch({ query: lowerQuery, limit: limit });
        } catch {
            // Ignore fetch errors
        }
    }

    for (const member of guild.members.cache.values()) {
        const username = member.user.username.toLowerCase();
        const displayName = member.displayName.toLowerCase();
        const globalName = member.user.globalName?.toLowerCase() || '';

        if (
            username.includes(lowerQuery) ||
            displayName.includes(lowerQuery) ||
            globalName.includes(lowerQuery)
        ) {
            results.push(member);
            if (results.length >= limit) break;
        }
    }

    // Sort by best match (starts with > contains)
    results.sort((a, b) => {
        const aUsername = a.user.username.toLowerCase();
        const bUsername = b.user.username.toLowerCase();
        const aStartsWith = aUsername.startsWith(lowerQuery) ? 0 : 1;
        const bStartsWith = bUsername.startsWith(lowerQuery) ? 0 : 1;
        return aStartsWith - bStartsWith;
    });

    return results.slice(0, limit);
}

/**
 * Resolves a single member from input (ID, mention, or username)
 * @param {import('discord.js').Guild} guild - Discord guild
 * @param {string} input - User ID, mention, or username
 * @returns {Promise<import('discord.js').GuildMember|null>} Resolved member or null
 */
async function resolveMember(guild, input) {
    if (!input) return null;

    const trimmed = input.trim();

    // Check if it's a user ID
    if (/^\d{17,19}$/.test(trimmed)) {
        return await guild.members.fetch(trimmed).catch(() => null);
    }

    // Check if it's a mention
    const mentionMatch = trimmed.match(/^<@!?(\d{17,19})>$/);
    if (mentionMatch) {
        return await guild.members.fetch(mentionMatch[1]).catch(() => null);
    }

    // Search by exact username or display name
    const members = await resolveMembers(guild, trimmed, 1);
    return members[0] || null;
}

/**
 * Generates autocomplete choices for member selection
 * @param {import('discord.js').Guild} guild - Discord guild
 * @param {string} query - Search query
 * @returns {Promise<{name: string, value: string}[]>} Autocomplete choices
 */
async function getMemberAutocomplete(guild, query) {
    const members = await resolveMembers(guild, query, 25);

    return members.map(member => ({
        name: `${member.user.username} (${member.displayName})`.slice(0, 100),
        value: member.id
    }));
}

module.exports = {
    resolveMembers,
    resolveMember,
    getMemberAutocomplete
};
