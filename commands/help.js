const {
    SlashCommandBuilder,
    ContainerBuilder,
    MessageFlags,
    ButtonBuilder,
    ButtonStyle,
    ComponentType
} = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Показати довідку по командам бота'),

    async execute(interaction) {
        const client = interaction.client;
        let currentCategory = 'general';

        // Categorize commands
        const categories = {
            general: {
                name: '📊 Загальне',
                description: 'Основні команди для інформації',
                emoji: '📊',
                commands: ['serverinfo', 'stats', 'help', 'offer', 'report']
            },
            utility: {
                name: '🔧 Утиліти',
                description: 'Корисні інструменти',
                emoji: '🔧',
                commands: ['avatar', 'user', 'inviteinfo', 'tag', 'ai']
            },
            moderation: {
                name: '🛡️ Модерація',
                description: 'Команди для модераторів',
                emoji: '🛡️',
                commands: ['ban', 'kick', 'unban', 'timeout', 'url_blacklist']
            },
            fun: {
                name: '🎮 Розваги',
                description: 'Розважальні команди',
                emoji: '🎮',
                commands: ['clan', 'offline']
            },
            music: {
                name: '🎵 Музика',
                description: 'Команди для програвання музики',
                emoji: '🎵',
                commands: ['play', 'music']
            }
        };

        // Build command list for a category
        const buildCommandList = (categoryId) => {
            const category = categories[categoryId];
            const commandList = [];

            for (const cmdName of category.commands) {
                const cmd = client.commands.get(cmdName);
                if (cmd) {
                    const options = cmd.data.options || [];
                    const hasSubcommands = options.length > 0 && options[0].type === 1;

                    if (hasSubcommands) {
                        // Show each subcommand as a separate entry
                        for (const sub of options) {
                            const subOpts = (sub.options || []).map(o => {
                                const required = o.required ? '' : '?';
                                return `\`${o.name}${required}\``;
                            }).join(' ');

                            commandList.push({
                                name: `/${cmd.data.name} ${sub.name}`,
                                description: sub.description,
                                options: subOpts
                            });
                        }
                    } else {
                        const optionsStr = options.map(o => {
                            const required = o.required ? '' : '?';
                            return `\`${o.name}${required}\``;
                        }).join(' ');

                        commandList.push({
                            name: `/${cmd.data.name}`,
                            description: cmd.data.description,
                            options: optionsStr
                        });
                    }
                }
            }

            return commandList;
        };

        // Build container for category
        const buildContainer = (categoryId) => {
            const category = categories[categoryId];
            const commands = buildCommandList(categoryId);

            const container = new ContainerBuilder().setAccentColor(0x5865F2);

            // Header
            container.addSectionComponents(section =>
                section
                    .addTextDisplayComponents(
                        td => td.setContent(`### 📚 Довідка по командам`),
                        td => td.setContent(`> ${category.description}`)
                    )
                    .setThumbnailAccessory(thumb =>
                        thumb.setURL(client.user.displayAvatarURL({ size: 256 }))
                    )
            );

            // Category buttons
            const categoryButtons = Object.entries(categories).map(([id, cat]) =>
                new ButtonBuilder()
                    .setCustomId(`help_${id}`)
                    .setLabel(cat.name.split(' ')[1]) // Remove emoji from label
                    .setEmoji(cat.emoji)
                    .setStyle(id === categoryId ? ButtonStyle.Primary : ButtonStyle.Secondary)
                    .setDisabled(id === categoryId)
            );

            container.addActionRowComponents(ar =>
                ar.addComponents(...categoryButtons)
            );

            container.addSeparatorComponents(sep => sep);

            // Command list
            container.addTextDisplayComponents(
                td => td.setContent(`**${category.name}**`)
            );

            if (commands.length === 0) {
                container.addTextDisplayComponents(
                    td => td.setContent('*Немає команд у цій категорії*')
                );
            } else {
                for (const cmd of commands) {
                    const cmdText = cmd.options
                        ? `**${cmd.name}** ${cmd.options}\n> ${cmd.description}`
                        : `**${cmd.name}**\n> ${cmd.description}`;

                    container.addTextDisplayComponents(
                        td => td.setContent(cmdText)
                    );
                }
            }

            // Footer
            container.addSeparatorComponents(sep => sep);
            container.addTextDisplayComponents(
                td => td.setContent(`💡 *Використовуйте \`/command\` для виконання команди*`),
                td => td.setContent(`📊 *Всього команд: ${client.commands.size}*`)
            );

            return container;
        };

        // Initial reply
        const response = await interaction.reply({
            components: [buildContainer('general')],
            flags: MessageFlags.IsComponentsV2,
            fetchReply: true
        });

        // Collector for button interactions
        const collector = response.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 300_000 // 5 minutes
        });

        collector.on('collect', async i => {
            if (i.user.id !== interaction.user.id) {
                return i.reply({
                    content: 'Ця довідка не для вас! Використайте `/help` самі.',
                    flags: MessageFlags.Ephemeral
                });
            }

            const categoryId = i.customId.replace('help_', '');
            if (categories[categoryId]) {
                currentCategory = categoryId;
                await i.update({
                    components: [buildContainer(categoryId)],
                    flags: MessageFlags.IsComponentsV2
                });
            }
        });

        collector.on('end', () => {
            // Optionally disable buttons after timeout
        });
    }
};
