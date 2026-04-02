const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

/**
 * Checks if a user has Nitro indicators and updates their role accordingly.
 * @param {import('discord.js').GuildMember} member
 * @param {import('discord.js').User} user
 * @returns {Promise<{action: 'added' | 'removed' | 'none' | 'error', message?: string}>}
 */
async function checkAndAssignNitroRole(member, user) {
    const config = getConfig();
    const roleId = config.roles?.nitroRoleId;
    if (!roleId) return { action: 'error', message: 'nitroRoleId not configured' };

    const role = member.guild.roles.cache.get(roleId);
    if (!role) return { action: 'error', message: 'Nitro role not found on server' };

    let fullUser = user;
    if (!fullUser.banner && !fullUser.partial) {
        try {
            fullUser = await member.client.users.fetch(user.id, { force: true });
        } catch (e) {
            return { action: 'error', message: 'Failed to fetch user profile' };
        }
    }

    const hasNitro = fullUser.avatar?.startsWith('a_') || !!fullUser.banner || !!member.avatar;
    const hasRole = member.roles.cache.has(roleId);

    try {
        if (hasNitro && !hasRole) {
            await member.roles.add(role);
            return { action: 'added', message: `Nitro знайдено! Вам видано роль ${role.name}.` };
        }

        if (!hasNitro && hasRole) {
            await member.roles.remove(role);
            return { action: 'removed', message: `Nitro не знайдено. Роль ${role.name} забрано.` };
        }

        return { action: 'none' };
    } catch (error) {
        console.error('Error in checkAndAssignNitroRole:', error);
        return { action: 'error', message: 'Не вдалося оновити роль.' };
    }
}

module.exports = { checkAndAssignNitroRole };
