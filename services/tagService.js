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
    if (!roleId) return { action: 'error', message: 'furryRoleId not configured in config.json' };

    const role = member.guild.roles.cache.get(roleId);
    if (!role) return { action: 'error', message: 'Role not found on server' };

    // Ensure we have the full user with primaryGuild
    // If the passed user doesn't have it (e.g. from cache), we might need to fetch it.
    // However, the caller should ideally provide a fetched user or we fetch it here.
    let fullUser = user;
    if (!fullUser.primaryGuild && !fullUser.partial) {
        // Try to fetch if missing
        try {
            fullUser = await member.client.users.fetch(user.id, { force: true });
        } catch (e) {
            console.error('Failed to fetch user for tag check:', e);
            return { action: 'error', message: 'Failed to fetch user profile' };
        }
    }

    const identityGuildId = fullUser.primaryGuild?.identityGuildId;
    const hasTag = identityGuildId === targetGuildId;

    try {
        if (hasTag) {
            if (!member.roles.cache.has(roleId)) {
                await member.roles.add(role);
                return { action: 'added', message: `Тег знайдено! Вам видано роль ${role.name}.` };
            } else {
                return { action: 'none', message: 'У вас вже є ця роль.' };
            }
        } else {
            if (member.roles.cache.has(roleId)) {
                await member.roles.remove(role);
                return { action: 'removed', message: `Тег не знайдено. Роль ${role.name} забрано.` };
            } else {
                return { action: 'none', message: 'Тег не знайдено у вашому профілі (Primary Guild).' };
            }
        }
    } catch (error) {
        console.error('Error in checkAndAssignRole:', error);
        return { action: 'error', message: 'Не вдалося оновити роль. Перевірте права бота.' };
    }
}

module.exports = { checkAndAssignRole };
