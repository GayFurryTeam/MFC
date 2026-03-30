const { SlashCommandBuilder, AttachmentBuilder, MessageFlags } = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');
const levelingService = require('../services/levelingService');
const voiceTrackingService = require('../services/voiceTrackingService');
const { generateRankCard } = require('../utils/rankCard');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rank')
        .setDescription('Показати картку рангу')
        .addStringOption(option =>
            option.setName('user')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(false)
                .setAutocomplete(true)),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const userInput = interaction.options.getString('user');

        let member;
        if (userInput) {
            member = await resolveMember(interaction.guild, userInput);
            if (!member) {
                return interaction.reply({
                    content: '❌ Учасника не знайдено.',
                    flags: MessageFlags.Ephemeral,
                });
            }
        } else {
            member = interaction.member;
        }

        await interaction.deferReply();

        const userId = member.user.id;

        const [userData, rank, voiceSeconds] = await Promise.all([
            levelingService.getUserData(userId),
            levelingService.getRank(userId),
            voiceTrackingService.getVoiceTime(userId),
        ]);

        const level = userData.level;
        const totalXpForCurrentLevel = levelingService.getTotalXpForLevel(level);
        const totalXpForNextLevel = levelingService.getTotalXpForLevel(level + 1);
        const currentXp = userData.xp - totalXpForCurrentLevel;
        const requiredXp = totalXpForNextLevel - totalXpForCurrentLevel;

        const buffer = await generateRankCard({
            avatarUrl: member.user.displayAvatarURL({ size: 256, extension: 'png' }),
            username: member.user.username,
            displayName: member.displayName,
            level,
            currentXp,
            requiredXp,
            totalXp: userData.xp,
            rank,
            voiceTime: voiceTrackingService.formatVoiceTime(voiceSeconds),
            totalMessages: userData.total_messages,
        });

        const attachment = new AttachmentBuilder(buffer, { name: 'rank.png' });
        const reply = await interaction.editReply({ files: [attachment] });

        setTimeout(() => {
            reply.delete().catch(() => {});
        }, 5000);
    },
};
