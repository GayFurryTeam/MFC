const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle,
    ComponentType
} = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('avatar')
        .setDescription('Отримати аватарку учасника')
        .addStringOption(option =>
            option.setName('user')
                .setDescription('Учасник (ID, згадка або username)')
                .setRequired(false)
                .setAutocomplete(true))
        .addIntegerOption(option =>
            option.setName('size')
                .setDescription('Розмір зображення')
                .setRequired(false)
                .addChoices(
                    { name: '64px', value: 64 },
                    { name: '128px', value: 128 },
                    { name: '256px', value: 256 },
                    { name: '512px', value: 512 },
                    { name: '1024px', value: 1024 },
                    { name: '2048px', value: 2048 },
                    { name: '4096px', value: 4096 }
                )),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();
        const choices = await getMemberAutocomplete(interaction.guild, focusedValue);
        await interaction.respond(choices);
    },

    async execute(interaction) {
        const userInput = interaction.options.getString('user');
        const size = interaction.options.getInteger('size') || 1024;

        let member;
        if (userInput) {
            member = await resolveMember(interaction.guild, userInput);
            if (!member) {
                return interaction.reply({
                    content: '❌ Учасника не знайдено.',
                    flags: MessageFlags.Ephemeral
                });
            }
        } else {
            member = interaction.member;
        }

        const user = member.user;
        const isAnimated = user.avatar?.startsWith('a_');

        // Build container
        const container = new ContainerBuilder().setAccentColor(member.displayColor || 0x5865F2);

        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    td => td.setContent(`### 🖼️ Аватарка: ${user.username}`),
                    td => td.setContent(`**ID:** ${user.id}`),
                    td => td.setContent(`**Розмір:** ${size}px`)
                )
                .setThumbnailAccessory(thumb =>
                    thumb.setURL(user.displayAvatarURL({ size: 256, dynamic: true }))
                )
        );

        // Avatar image
        const avatarURL = user.displayAvatarURL({ size: size, dynamic: true });
        container.addMediaGalleryComponents(gallery =>
            gallery.addItems(item =>
                item.setURL(avatarURL).setDescription(`Аватарка ${user.username}`)
            )
        );

        // Format buttons
        const formats = ['png', 'jpg', 'webp'];
        if (isAnimated) formats.push('gif');

        container.addActionRowComponents(ar =>
            ar.addComponents(
                ...formats.map(format =>
                    new ButtonBuilder()
                        .setLabel(format.toUpperCase())
                        .setStyle(ButtonStyle.Link)
                        .setURL(user.displayAvatarURL({ size: size, extension: format }))
                )
            )
        );

        // Server avatar if different
        if (member.avatar && member.avatar !== user.avatar) {
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent('**Серверна аватарка:**')
            );
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item =>
                    item.setURL(member.displayAvatarURL({ size: size, dynamic: true }))
                        .setDescription('Серверна аватарка')
                )
            );
        }

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
