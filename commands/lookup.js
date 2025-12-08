const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');
const {
    searchCachedServers,
    fetchServerByInvite,
    fetchServerById,
    getCachedServer
} = require('../utils/serverCache');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('lookup')
        .setDescription('Переглянути інформацію про зовнішній сервер')
        .addStringOption(option =>
            option.setName('server')
                .setDescription('Інвайт, ID сервера або пошук')
                .setRequired(true)
                .setAutocomplete(true)),

    async autocomplete(interaction) {
        const focusedValue = interaction.options.getFocused();

        // Search cached servers
        const cachedServers = searchCachedServers(focusedValue);

        const choices = cachedServers
            .slice(0, 25)
            .map(server => ({
                name: `${server.name} (${server.approximateMemberCount?.toLocaleString() || '?'} members)`,
                value: server.id
            }));

        // If input looks like an invite or ID, add it as option
        if (focusedValue.length > 5 && choices.length < 25) {
            choices.unshift({
                name: `🔍 Шукати: ${focusedValue}`,
                value: focusedValue
            });
        }

        await interaction.respond(choices);
    },

    async execute(interaction) {
        await interaction.deferReply();

        const input = interaction.options.getString('server');
        let serverData = null;
        let source = '';

        // Try to determine input type
        const isInvite = input.includes('discord.gg') || input.includes('discord.com/invite') ||
            (!input.match(/^\d{17,19}$/) && input.length < 20);
        const isId = input.match(/^\d{17,19}$/);

        if (isId) {
            // Try cache first
            serverData = getCachedServer(input);
            if (serverData) {
                source = '(з кешу)';
            }

            // Try to get fresh data
            const freshData = await fetchServerById(interaction.client, input);
            if (freshData) {
                serverData = freshData;
                source = '';
            } else if (!serverData) {
                return interaction.editReply({
                    content: '❌ Сервер не знайдено. Спробуйте використати інвайт-посилання.'
                });
            }
        } else if (isInvite || input.length < 20) {
            // Treat as invite code
            serverData = await fetchServerByInvite(interaction.client, input);
            if (!serverData) {
                // Try to find in cache by name or invite code
                const cachedServers = searchCachedServers(input);
                if (cachedServers.length > 0) {
                    serverData = cachedServers[0];
                    source = '(з кешу - інвайт прострочений)';
                } else {
                    return interaction.editReply({
                        content: '❌ Інвайт прострочений або недійсний. Сервер не знайдено в кеші.'
                    });
                }
            }
        } else {
            return interaction.editReply({
                content: '❌ Невірний формат. Використайте інвайт-посилання або ID сервера.'
            });
        }

        // Build container
        const container = new ContainerBuilder().setAccentColor(0x5865F2);

        // Header
        const iconUrl = serverData.icon
            ? `https://cdn.discordapp.com/icons/${serverData.id}/${serverData.icon}.${serverData.icon.startsWith('a_') ? 'gif' : 'png'}?size=256`
            : 'https://cdn.discordapp.com/embed/avatars/0.png';

        container.addSectionComponents(section =>
            section
                .addTextDisplayComponents(
                    td => td.setContent(`### 🌐 ${serverData.name} ${source}`),
                    td => td.setContent(`**ID:** \`${serverData.id}\``),
                    td => td.setContent(serverData.description || 'Без опису')
                )
                .setThumbnailAccessory(thumb => thumb.setURL(iconUrl))
        );

        container.addSeparatorComponents(sep => sep);

        // Stats
        container.addTextDisplayComponents(
            td => td.setContent('**📊 Статистика**'),
            td => td.setContent(`**Учасників:** ${serverData.approximateMemberCount?.toLocaleString() || 'Невідомо'}`),
            td => td.setContent(`**Онлайн:** ${serverData.approximatePresenceCount?.toLocaleString() || 'Невідомо'}`),
            td => td.setContent(`**Бусти:** ${serverData.premiumSubscriptionCount || 0}`)
        );

        // Features
        if (serverData.features && serverData.features.length > 0) {
            container.addSeparatorComponents(sep => sep);
            const featuresText = serverData.features
                .slice(0, 15)
                .map(f => `\`${f}\``)
                .join(', ');
            container.addTextDisplayComponents(
                td => td.setContent('**✨ Особливості**'),
                td => td.setContent(featuresText)
            );
        }

        // Banner
        if (serverData.banner) {
            const bannerUrl = `https://cdn.discordapp.com/banners/${serverData.id}/${serverData.banner}.${serverData.banner.startsWith('a_') ? 'gif' : 'png'}?size=1024`;
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(td => td.setContent('**🎨 Банер**'));
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item => item.setURL(bannerUrl).setDescription('Банер сервера'))
            );
        }

        // Splash
        if (serverData.splash) {
            const splashUrl = `https://cdn.discordapp.com/splashes/${serverData.id}/${serverData.splash}.png?size=1024`;
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(td => td.setContent('**🖼️ Splash**'));
            container.addMediaGalleryComponents(gallery =>
                gallery.addItems(item => item.setURL(splashUrl).setDescription('Invite splash'))
            );
        }

        // Invite button
        if (serverData.inviteCode || serverData.vanityUrlCode) {
            const inviteUrl = `https://discord.gg/${serverData.vanityUrlCode || serverData.inviteCode}`;
            container.addSeparatorComponents(sep => sep);
            container.addActionRowComponents(row =>
                row.addComponents(
                    new ButtonBuilder()
                        .setLabel('Приєднатись')
                        .setStyle(ButtonStyle.Link)
                        .setURL(inviteUrl)
                        .setEmoji('🔗')
                )
            );
        }

        // Cache info
        if (serverData.cachedAt) {
            const cachedDate = new Date(serverData.cachedAt);
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent(`*Кешовано: <t:${Math.floor(cachedDate.getTime() / 1000)}:R>*`)
            );
        }

        await interaction.editReply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
    }
};
