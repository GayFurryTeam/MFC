const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const activityService = require('../services/activityService');
const fs = require('fs');
const path = require('path');

function getConfig() {
    try {
        const configPath = path.join(__dirname, '../config.json');
        const configFile = fs.readFileSync(configPath, 'utf8');
        return JSON.parse(configFile);
    } catch (error) {
        return { groups: [] };
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('offline')
        .setDescription('Показати учасників, які не були онлайн більше 7 днів')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        const guild = interaction.guild;
        const config = getConfig();
        const groups = config.groups || [];

        // Fetch all members if cache is incomplete
        if (guild.members.cache.size < guild.memberCount) {
            try {
                await guild.members.fetch();
            } catch (error) {
                console.error('Failed to fetch members:', error);
                // Continue with cached members, but warn?
                // For now just continue, as we might have enough data.
            }
        }

        // Get all tracked activity
        // We need to query the DB for all users, or just iterate members and check DB?
        // Iterating members is safer to ensure they are still in the guild.

        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const inactiveMembers = [];

        for (const member of guild.members.cache.values()) {
            if (member.user.bot) continue;

            // Check current presence
            const isOnline = member.presence && member.presence.status !== 'offline';

            if (isOnline) {
                // They are online right now, so they are active.
                // Ensure DB is updated
                activityService.updateActivity(member.id, member.user.username);
                continue;
            }

            // They are offline. Check DB for last seen.
            const lastSeen = await activityService.getLastSeen(member.id);

            let isInactive = false;
            if (lastSeen) {
                if (new Date(lastSeen) < sevenDaysAgo) {
                    isInactive = true;
                }
            } else {
                // No record. Assume inactive if offline?
                // Or maybe they just haven't been seen since tracking started.
                // We'll include them but maybe mark as "No Data".
                // But user wants "offline > 7 days".
                // If we just started tracking, everyone has "No Data".
                // We'll include them.
                isInactive = true;
            }

            if (isInactive) {
                inactiveMembers.push({
                    member: member,
                    lastSeen: lastSeen
                });
            }
        }

        // Group by configured groups
        const resultFields = [];

        for (const group of groups) {
            const role = guild.roles.cache.get(group.id);
            const channel = guild.channels.cache.get(group.id);

            let groupMembers = [];
            let groupName = group.name;

            if (role) {
                groupMembers = inactiveMembers.filter(m => m.member.roles.cache.has(role.id));
            } else if (channel) {
                // If it's a channel, maybe check if they have permission to view/connect?
                // For now, let's assume it's based on permissions.
                groupMembers = inactiveMembers.filter(m => channel.permissionsFor(m.member).has(PermissionFlagsBits.ViewChannel));
            } else {
                // ID not found
                continue;
            }

            if (groupMembers.length > 0) {
                // Format list
                const list = groupMembers.map(m => `<@${m.member.id}>`).join(', ');
                // Truncate if too long
                const truncatedList = list.length > 1000 ? list.substring(0, 1000) + '...' : list;

                resultFields.push({
                    name: `${groupName} (${groupMembers.length})`,
                    value: truncatedList || 'Нікого'
                });
            } else {
                resultFields.push({
                    name: `${groupName} (0)`,
                    value: 'Всі активні або нікого немає'
                });
            }
        }

        // Also list "Others" (not in any group)? Optional.
        // The user specifically asked for "something like this" with the list.
        // So we only show the groups.

        const embed = new EmbedBuilder()
            .setTitle('Учасники офлайн > 7 днів')
            .setColor(0xFF0000)
            .setDescription('Список учасників, які не заходили в мережу більше 7 днів (або з моменту початку відстеження).')
            .addFields(resultFields)
            .setTimestamp();

        await interaction.editReply({ embeds: [embed] });
    },
};
