const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const activityService = require('../services/activityService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('offline')
        .setDescription('Показати учасників, які не були онлайн більше 30 днів')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });

        const guild = interaction.guild;

        // Fetch all members if cache is incomplete
        if (guild.members.cache.size < guild.memberCount) {
            try {
                await guild.members.fetch();
            } catch (error) {
                console.error('Failed to fetch members:', error);
            }
        }

        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const inactiveMembers = [];

        for (const member of guild.members.cache.values()) {
            if (member.user.bot) continue;

            // Check current presence
            const isOnline = member.presence && member.presence.status !== 'offline';

            if (isOnline) {
                activityService.updateActivity(member.id, member.user.username);
                continue;
            }

            // They are offline. Check DB for last seen.
            const lastSeen = await activityService.getLastSeen(member.id);

            let isInactive = false;
            if (lastSeen) {
                if (new Date(lastSeen) < thirtyDaysAgo) {
                    isInactive = true;
                }
            } else {
                // No record. Assume inactive if offline.
                isInactive = true;
            }

            if (isInactive) {
                inactiveMembers.push({
                    member: member,
                    lastSeen: lastSeen
                });
            }
        }

        // Sort by last seen (oldest first)
        inactiveMembers.sort((a, b) => {
            if (!a.lastSeen) return -1;
            if (!b.lastSeen) return 1;
            return new Date(a.lastSeen) - new Date(b.lastSeen);
        });

        const list = inactiveMembers.map(m => {
            const timeStr = m.lastSeen ? `<t:${Math.floor(new Date(m.lastSeen).getTime() / 1000)}:R>` : 'Давно/Невідомо';
            return `<@${m.member.id}> (${timeStr})`;
        }).join('\n');

        // Split into chunks if too long
        const chunks = [];
        let currentChunk = '';

        if (list.length === 0) {
            currentChunk = 'Всі учасники активні!';
        } else {
            const lines = list.split('\n');
            for (const line of lines) {
                if (currentChunk.length + line.length > 3900) {
                    chunks.push(currentChunk);
                    currentChunk = '';
                }
                currentChunk += line + '\n';
            }
        }
        if (currentChunk) chunks.push(currentChunk);

        if (chunks.length === 0) {
            const embed = new EmbedBuilder()
                .setTitle('Учасники офлайн > 30 днів')
                .setColor("#FF0000")
                .setDescription('Всі учасники активні!');
            await interaction.editReply({ embeds: [embed] });
        } else {
            // Send first chunk
            const embed = new EmbedBuilder()
                .setTitle(`Учасники офлайн > 30 днів (${inactiveMembers.length})`)
                .setColor("#FF0000")
                .setDescription(chunks[0]);

            await interaction.editReply({ embeds: [embed] });

            // Send remaining chunks as follow-ups
            for (let i = 1; i < chunks.length; i++) {
                const followUpEmbed = new EmbedBuilder()
                    .setColor("#FF0000")
                    .setDescription(chunks[i]);
                await interaction.followUp({ embeds: [followUpEmbed], ephemeral: true });
            }
        }
    },
};
