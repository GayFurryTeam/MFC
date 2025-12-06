const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const { getMemberAutocomplete, resolveMember } = require('../utils/memberResolver');

// Fetch server-specific member data (for server banner)
async function fetchMemberBanner(client, guildId, userId) {
    try {
        const response = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${userId}`, {
            headers: { 'Authorization': `Bot ${client.token}` }
        });
        if (response.ok) {
            return await response.json();
        }
    } catch (error) { }
    return null;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('banner')
        .setDescription('Отримати банер учасника')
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
                    flags: MessageFlags.Ephemeral
                });
            }
        } else {
            member = interaction.member;
        }

        const user = member.user;

        // Fetch full user data for banner
        const fetchedUser = await user.fetch().catch(() => user);

        // Check if user has any banner
        const hasGlobalBanner = fetchedUser.banner;

        // Fetch server-specific banner
        const memberData = await fetchMemberBanner(interaction.client, interaction.guild.id, user.id);
        const hasServerBanner = memberData?.banner;

        if (!hasGlobalBanner && !hasServerBanner) {
            return interaction.reply({
                content: `❌ **${user.username}** не має банера.`,
                flags: MessageFlags.Ephemeral
            });
        }

        // Build container
        const container = new ContainerBuilder().setAccentColor(member.displayColor || 0x5865F2);

        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    td => td.setContent(`### 🎨 Банер: ${user.username}`),
                    td => td.setContent(`**ID:** ${user.id}`)
                )
                .setThumbnailAccessory(thumb =>
                    thumb.setURL(user.displayAvatarURL({ size: 256 }))
                )
        );

        // Global banner
        if (hasGlobalBanner) {
            const isAnimated = fetchedUser.banner.startsWith('a_');
            const bannerURL = fetchedUser.bannerURL({ size: 4096 });

            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent('**🌐 Глобальний банер**')
            );
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item =>
                    item.setURL(bannerURL).setDescription('Глобальний банер')
                )
            );

            // Format buttons for global banner
            const formats = ['png', 'jpg', 'webp'];
            if (isAnimated) formats.push('gif');

            container.addActionRowComponents(ar =>
                ar.addComponents(
                    ...formats.map(format =>
                        new ButtonBuilder()
                            .setLabel(format.toUpperCase())
                            .setStyle(ButtonStyle.Link)
                            .setURL(fetchedUser.bannerURL({ size: 4096, extension: format }))
                    )
                )
            );
        }

        // Server banner (Nitro feature)
        if (hasServerBanner) {
            const ext = memberData.banner.startsWith('a_') ? 'gif' : 'png';
            const serverBannerUrl = `https://cdn.discordapp.com/guilds/${interaction.guild.id}/users/${user.id}/banners/${memberData.banner}.${ext}?size=4096`;

            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent('**🏠 Банер на сервері** (Nitro)')
            );
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item =>
                    item.setURL(serverBannerUrl).setDescription('Серверний банер')
                )
            );

            // Format buttons for server banner
            const serverFormats = ['png'];
            if (memberData.banner.startsWith('a_')) serverFormats.push('gif');

            container.addActionRowComponents(ar =>
                ar.addComponents(
                    ...serverFormats.map(format => {
                        const url = `https://cdn.discordapp.com/guilds/${interaction.guild.id}/users/${user.id}/banners/${memberData.banner}.${format}?size=4096`;
                        return new ButtonBuilder()
                            .setLabel(`Сервер ${format.toUpperCase()}`)
                            .setStyle(ButtonStyle.Link)
                            .setURL(url);
                    })
                )
            );
        }

        await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
