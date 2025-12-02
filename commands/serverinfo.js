const {
    SlashCommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    ChannelType,
    ContainerBuilder,
    SectionBuilder,
    TextDisplayBuilder,
    MessageFlags
} = require('discord.js');
const fs = require('fs');
const path = require('path');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('serverinfo')
        .setDescription('Показує детальну статистику сервера по категоріям (V2 Components).'),
    async execute(interaction) {
        const { guild } = interaction;
        let currentCategory = 'general';
        let emojiPage = 0;

        // Helper to get a random quote
        const getRandomQuote = () => {
            try {
                const quotesPath = path.join(__dirname, '../utils/quotes.txt');
                if (fs.existsSync(quotesPath)) {
                    const data = fs.readFileSync(quotesPath, 'utf-8');
                    const quotes = data.split('\n').filter(line => line.trim() !== '');
                    if (quotes.length > 0) {
                        return quotes[Math.floor(Math.random() * quotes.length)].replace(/"/g, '');
                    }
                }
            } catch (error) {
                console.error('Error reading quotes:', error);
            }
            return 'Ласкаво просимо на сервер!';
        };

        const formatDate = (date) => {
            return `<t:${Math.floor(date.getTime() / 1000)}:F> (<t:${Math.floor(date.getTime() / 1000)}:R>)`;
        };

        // Helper to create Button Rows (Categories only)
        const createNavigationRows = (currentSelection) => {
            const categories = [
                { id: 'general', label: 'Загальне', emoji: '📊' },
                { id: 'members', label: 'Учасники', emoji: '👥' },
                { id: 'channels', label: 'Канали', emoji: '💬' },
                { id: 'roles', label: 'Ролі', emoji: '🎭' },
                { id: 'emojis', label: 'Емодзі', emoji: '😀' },
                { id: 'features', label: 'Особливості', emoji: '🔒' }
            ];

            const rows = [];
            let currentComponents = [];

            // Build category buttons
            categories.forEach((cat, index) => {
                const isSelected = currentSelection === cat.id;
                const button = new ButtonBuilder()
                    .setCustomId(cat.id)
                    .setLabel(cat.label)
                    .setEmoji(cat.emoji)
                    .setStyle(isSelected ? ButtonStyle.Primary : ButtonStyle.Secondary)
                    .setDisabled(isSelected);

                currentComponents.push(button);

                if (currentComponents.length === 5 || index === categories.length - 1) {
                    rows.push(new ActionRowBuilder().setComponents(currentComponents));
                    currentComponents = [];
                }
            });

            return rows;
        };

        // Helper to add navigation rows to container
        const addNavigation = (container, selection) => {
            const rows = createNavigationRows(selection);
            rows.forEach(row => {
                container.addActionRowComponents(ar => ar.setComponents(row.components));
            });
            return container;
        };

        // Common Header Builder
        const addHeader = (container, title) => {
            const quote = getRandomQuote();
            return container.addSectionComponents(section =>
                section
                    .addTextDisplayComponents(
                        td => td.setContent(`### ${title}`),
                        td => td.setContent(`**ID:** ${guild.id}`),
                        td => td.setContent(`> *${quote}*`)
                    )
                    .setThumbnailAccessory(thumb => thumb.setURL(guild.iconURL({ dynamic: true, size: 1024 }) || 'https://cdn.discordapp.com/embed/avatars/0.png'))
            );
        };

        // 1. General Info Container
        const buildGeneralContainer = () => {
            const container = new ContainerBuilder().setAccentColor(0x0099FF);
            addHeader(container, `📊 Інформація про сервер: ${guild.name}`);
            addNavigation(container, 'general');

            container
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**👑 Власник:** <@${guild.ownerId}>`),
                    td => td.setContent(`**📅 Створено:** ${formatDate(guild.createdAt)}`),
                    td => td.setContent(`**📝 Опис:** ${guild.description || 'Відсутній'}`),
                    td => td.setContent(`**🌍 Регіон:** ${guild.preferredLocale}`),
                    td => td.setContent(`**🔒 Верифікація:** ${guild.verificationLevel}`),
                    td => td.setContent(`**🚀 Бусти:** Рівень ${guild.premiumTier} (${guild.premiumSubscriptionCount || 0})`)
                );
            return container;
        };

        // 2. Members Container
        const buildMembersContainer = () => {
            const total = guild.memberCount;
            const bots = guild.members.cache.filter(m => m.user.bot).size;
            const online = guild.presences?.cache.filter(p => p.status === 'online').size || 0;
            const idle = guild.presences?.cache.filter(p => p.status === 'idle').size || 0;
            const dnd = guild.presences?.cache.filter(p => p.status === 'dnd').size || 0;
            const offline = total - (online + idle + dnd);

            const container = new ContainerBuilder().setAccentColor(0x00AA00);
            addHeader(container, `👥 Статистика Учасників`);
            addNavigation(container, 'members');

            container
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**Всього:** ${total}`),
                    td => td.setContent(`**Люди:** ${total - bots} (approx)`),
                    td => td.setContent(`**Боти:** ${bots} (cached)`),
                    td => td.setContent(`**Статуси (Cached):**\n🟢 Online: ${online}\n🌙 Idle: ${idle}\n🔴 DND: ${dnd}\n⚫ Offline: ${offline}`)
                );
            return container;
        };

        // 3. Channels Container
        const buildChannelsContainer = () => {
            const channels = guild.channels.cache;
            const text = channels.filter(c => c.type === ChannelType.GuildText).size;
            const voice = channels.filter(c => c.type === ChannelType.GuildVoice).size;
            const categories = channels.filter(c => c.type === ChannelType.GuildCategory).size;
            const total = channels.size;

            const container = new ContainerBuilder().setAccentColor(0xE67E22);
            addHeader(container, `💬 Статистика Каналів`);
            addNavigation(container, 'channels');

            container
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**Всього каналів:** ${total}`),
                    td => td.setContent(`**Категорії:** ${categories}`),
                    td => td.setContent(`**Текстові:** ${text}`),
                    td => td.setContent(`**Голосові:** ${voice}`)
                );
            return container;
        };

        // 4. Roles Container
        const buildRolesContainer = () => {
            const roles = guild.roles.cache;
            const sortedRoles = [...roles.values()].sort((a, b) => b.position - a.position);
            const topRoles = sortedRoles.slice(0, 10).map(r => `${r}`).join('\n') || 'None';

            const container = new ContainerBuilder().setAccentColor(0x9B59B6);
            addHeader(container, `🎭 Статистика Ролей`);
            addNavigation(container, 'roles');

            container
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**Всього ролей:** ${roles.size}`),
                    td => td.setContent(`**Найвищі ролі (Top 10):**\n${topRoles}`)
                );
            return container;
        };

        // 5. Emojis Container
        const buildEmojisContainer = (page = 0) => {
            const emojis = guild.emojis.cache;
            const stickers = guild.stickers.cache;
            const staticEmojis = emojis.filter(e => !e.animated).size;
            const animatedEmojis = emojis.filter(e => e.animated).size;

            // Chunking Logic
            const allEmojisList = emojis.map(e => e.toString());
            const chunks = [];
            let currentChunk = '';

            for (const emoji of allEmojisList) {
                if ((currentChunk + emoji).length > 1000) {
                    chunks.push(currentChunk);
                    currentChunk = '';
                }
                currentChunk += emoji + ' ';
            }
            if (currentChunk) chunks.push(currentChunk);
            if (chunks.length === 0) chunks.push('Немає емодзі');

            const totalPages = chunks.length;
            // Ensure page is within bounds
            if (page >= totalPages) page = totalPages - 1;
            if (page < 0) page = 0;

            const currentContent = chunks[page];

            const container = new ContainerBuilder().setAccentColor(0xF1C40F);
            addHeader(container, `😀 Емодзі та Стікери`);
            addNavigation(container, 'emojis');

            container
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**Емодзі:** ${emojis.size}`),
                    td => td.setContent(`Статичні: ${staticEmojis}`),
                    td => td.setContent(`Анімовані: ${animatedEmojis}`),
                    td => td.setContent(`**Стікери:** ${stickers.size}`)
                )
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**Всі емодзі (Сторінка ${page + 1}/${totalPages}):**`),
                    td => td.setContent(currentContent)
                );

            // Pagination Buttons at the BOTTOM
            if (totalPages > 1) {
                container
                    .addActionRowComponents(ar => ar.setComponents(
                        new ButtonBuilder()
                            .setCustomId('prev_page')
                            .setLabel('⬅️')
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(page === 0),
                        new ButtonBuilder()
                            .setCustomId('next_page')
                            .setLabel('➡️')
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(page >= totalPages - 1)
                    ));
            }

            return container;
        };

        // 6. Features Container
        const buildFeaturesContainer = () => {
            const features = guild.features.map(f => `\`${f}\``).join(', ') || 'Немає';

            const container = new ContainerBuilder().setAccentColor(0x95A5A6);
            addHeader(container, `🛡️ Особливості`);
            addNavigation(container, 'features');

            container
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(
                    td => td.setContent(`**Верифікація:** ${guild.verificationLevel}`),
                    td => td.setContent(`**NSFW Рівень:** ${guild.nsfwLevel}`),
                    td => td.setContent(`**MFA:** ${guild.mfaLevel}`),
                    td => td.setContent(`**Features:** ${features}`)
                );
            return container;
        };

        // Initial Reply
        const response = await interaction.reply({
            components: [buildGeneralContainer()],
            flags: MessageFlags.IsComponentsV2,
        });

        const collector = response.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 300_000
        });

        collector.on('collect', async i => {
            if (i.user.id !== interaction.user.id) {
                return i.reply({
                    content: 'Цей вибір не для вас!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const selection = i.customId;

            // Handle Pagination
            if (selection === 'prev_page') {
                emojiPage--;
                const newContainer = buildEmojisContainer(emojiPage);
                await i.update({ components: [newContainer], flags: MessageFlags.IsComponentsV2 });
                return;
            }

            if (selection === 'next_page') {
                emojiPage++;
                const newContainer = buildEmojisContainer(emojiPage);
                await i.update({ components: [newContainer], flags: MessageFlags.IsComponentsV2 });
                return;
            }

            // Handle Category Switch
            currentCategory = selection;
            let newContainer;

            switch (selection) {
                case 'general': newContainer = buildGeneralContainer(); break;
                case 'members': newContainer = buildMembersContainer(); break;
                case 'channels': newContainer = buildChannelsContainer(); break;
                case 'roles': newContainer = buildRolesContainer(); break;
                case 'emojis':
                    emojiPage = 0; // Reset page on switch
                    newContainer = buildEmojisContainer(emojiPage);
                    break;
                case 'features': newContainer = buildFeaturesContainer(); break;
            }

            await i.update({
                components: [newContainer],
                flags: MessageFlags.IsComponentsV2
            });
        });

        collector.on('end', () => {
            // Optional: Cleanup
        });
    },
};
