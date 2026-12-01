const fs = require('fs');
const path = require('path');

const NITRO_ROLE_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

function getConfig() {
    const configPath = path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

async function resolveFreshNitroData(member, user) {
    const [refreshedMember, refreshedUser] = await Promise.all([
        member.fetch(true),
        typeof user.fetch === 'function'
            ? user.fetch(true)
            : member.client.users.fetch(user.id, { force: true })
    ]);

    return { member: refreshedMember, user: refreshedUser };
}

function getNitroIndicators(member, user) {
    const indicators = [];

    // Discord gateway does not expose direct Nitro subscription state here.
    // Use only refreshed, visible perks that disappear when Nitro perks go away.
    if (user.avatar?.startsWith('a_')) indicators.push('animated-avatar');
    if (user.banner) indicators.push('profile-banner');
    if (member.avatar) indicators.push('guild-avatar');
    if (member.banner) indicators.push('guild-banner');

    return indicators;
}

/**
 * Checks if a user has Nitro indicators and updates their role accordingly.
 * @param {import('discord.js').GuildMember} member
 * @param {import('discord.js').User} user
 * @returns {Promise<{action: 'added' | 'removed' | 'none' | 'error', message?: string, indicators?: string[]}>}
 */
async function checkAndAssignNitroRole(member, user = member.user) {
    const config = getConfig();
    const roleId = config.roles?.nitroRoleId;
    if (!roleId) return { action: 'error', message: 'nitroRoleId not configured' };

    const role = member.guild.roles.cache.get(roleId);
    if (!role) return { action: 'error', message: 'Nitro role not found on server' };

    let refreshedMember;
    let refreshedUser;

    try {
        ({ member: refreshedMember, user: refreshedUser } = await resolveFreshNitroData(member, user));
    } catch (error) {
        console.error('[NitroRole] Failed to refresh member/user:', error);
        return { action: 'error', message: 'Failed to refresh member or user data' };
    }

    const indicators = getNitroIndicators(refreshedMember, refreshedUser);
    const hasNitro = indicators.length > 0;
    const hasRole = refreshedMember.roles.cache.has(roleId);

    try {
        if (hasNitro && !hasRole) {
            await refreshedMember.roles.add(role);
            return {
                action: 'added',
                message: `Nitro знайдено! Вам видано роль ${role.name}.`,
                indicators
            };
        }

        if (!hasNitro && hasRole) {
            await refreshedMember.roles.remove(role);
            return {
                action: 'removed',
                message: `Nitro не знайдено. Роль ${role.name} забрано.`,
                indicators
            };
        }

        return { action: 'none', indicators };
    } catch (error) {
        console.error('Error in checkAndAssignNitroRole:', error);
        return { action: 'error', message: 'Не вдалося оновити роль.', indicators };
    }
}

async function runNitroRoleSweep(guild) {
    const config = getConfig();
    const roleId = config.roles?.nitroRoleId;
    if (!roleId) return { checked: 0, added: 0, removed: 0, errors: 0, skipped: true };

    // The GuildMembers intent fills the cache on ready; only request members
    // from the gateway when the cache is known to be incomplete.
    if (guild.members.cache.size < guild.memberCount) {
        await guild.members.fetch();
    }

    const membersWithNitroRole = guild.members.cache.filter(member =>
        !member.user.bot && member.roles.cache.has(roleId)
    );

    const stats = { checked: 0, added: 0, removed: 0, errors: 0 };

    for (const member of membersWithNitroRole.values()) {
        stats.checked++;

        try {
            const result = await checkAndAssignNitroRole(member, member.user);

            if (result.action === 'added') stats.added++;
            else if (result.action === 'removed') stats.removed++;
            else if (result.action === 'error') stats.errors++;
        } catch (error) {
            stats.errors++;
            console.error(`[NitroRole] Sweep failed for ${member.user.tag}:`, error);
        }
    }

    return stats;
}

async function startNitroRoleSweep(client) {
    if (client.nitroRoleSweepInterval) return;

    const config = getConfig();
    const guildId = config.guildId;
    const roleId = config.roles?.nitroRoleId;
    if (!guildId || !roleId) return;

    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
        console.warn(`[NitroRole] Guild ${guildId} not found. Sweep disabled.`);
        return;
    }

    let sweepInProgress = false;

    const runSweep = async () => {
        if (sweepInProgress) return;

        sweepInProgress = true;
        try {
            const stats = await runNitroRoleSweep(guild);
            console.log(`[NitroRole] Sweep done. Checked: ${stats.checked}, added: ${stats.added}, removed: ${stats.removed}, errors: ${stats.errors}`);
        } catch (error) {
            console.error('[NitroRole] Sweep failed:', error);
        } finally {
            sweepInProgress = false;
        }
    };

    await runSweep();
    client.nitroRoleSweepInterval = setInterval(() => {
        runSweep().catch(error => console.error('[NitroRole] Scheduled sweep failed:', error));
    }, NITRO_ROLE_SWEEP_INTERVAL_MS);
}

module.exports = {
    checkAndAssignNitroRole,
    runNitroRoleSweep,
    startNitroRoleSweep
};
