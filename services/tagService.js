/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-require, import/no-dynamic-require */
const fs = require('fs');
const path = require('path');

function getConfig() {
    const configPath = path.join(__dirname, '../config.json');
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

const targetGuildId = '1265987613303509024';

/**
 * Checks if a user has the required tag and updates their role accordingly.
 * @param {import('discord.js').GuildMember} member - The guild member to update.
 * @param {import('discord.js').User} user - The user object (must have primaryGuild populated if possible, though fetch might be needed).
 * @returns {Promise<{action: 'added' | 'removed' | 'none' | 'error', message?: string}>}
 */
async function checkAndAssignRole(member, user) {
    const config = getConfig();
    const roleId = config.roles?.furryRoleId;
    if (!roleId) return { action: 'error', message: 'furryRoleId not configured' };

    const role = member.guild.roles.cache.get(roleId);
    if (!role) return { action: 'error', message: 'Role not found on server' };

    let fullUser = user;
    if (!fullUser.primaryGuild && !fullUser.partial) {
        try {
            fullUser = await member.client.users.fetch(user.id, { force: true });
        } catch (e) {
            return { action: 'error', message: 'Failed to fetch user profile' };
        }
    }

    const hasTag = fullUser.primaryGuild?.identityGuildId === targetGuildId;
    const hasRole = member.roles.cache.has(roleId);

    try {
        if (hasTag && !hasRole) {
            await member.roles.add(role);
            return { action: 'added', message: `Тег знайдено! Вам видано роль ${role.name}.` };
        }

        if (!hasTag && hasRole) {
            await member.roles.remove(role);
            return { action: 'removed', message: `Тег не знайдено. Роль ${role.name} забрано.` };
        }

        return {
            action: 'none',
            message: hasTag ? 'У вас вже є ця роль.' : 'Тег не знайдено у вашому профілі.'
        };
    } catch (error) {
        console.error('Error in checkAndAssignRole:', error);
        return { action: 'error', message: 'Не вдалося оновити роль.' };
    }
}

module.exports = { checkAndAssignRole };
