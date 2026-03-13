const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { useQueue, QueueRepeatMode } = require('discord-player');

const CUSTOM_CHANNELS_CATEGORY_ID = '1285329773853413417';

function createProgressBar(current, total, length = 15) {
    if (!total || total === 0) return '▬'.repeat(length);
    const progress = Math.round((current / total) * length);
    return '▓'.repeat(progress) + '░'.repeat(length - progress);
}

function checkMusicCategory(interaction) {
    const voiceChannel = interaction.member.voice.channel;
    if (!voiceChannel) {
        interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xFF0000)
                    .setDescription('❌ Ви повинні бути в голосовому каналі!')
            ],
            ephemeral: true
        });
        return false;
    }
    if (voiceChannel.parentId !== CUSTOM_CHANNELS_CATEGORY_ID) {
        interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xFF0000)
                    .setDescription('❌ Музику можна програвати тільки в голосових каналах музичної категорії!')
            ],
            ephemeral: true
        });
        return false;
    }
    return true;
}

function getQueue(interaction, { allowPaused = false } = {}) {
    if (!checkMusicCategory(interaction)) return null;

    const queue = useQueue(interaction.guildId);
    if (!queue || (!queue.isPlaying() && !(allowPaused && queue.currentTrack))) {
        interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xFF0000)
                    .setDescription('❌ Зараз нічого не грає!')
            ],
            ephemeral: true
        });
        return null;
    }
    return queue;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('music')
        .setDescription('Керування музикою')
        .addSubcommand(sub =>
            sub.setName('skip').setDescription('Пропустити поточний трек')
        )
        .addSubcommand(sub =>
            sub.setName('stop').setDescription('Зупинити музику та очистити чергу')
        )
        .addSubcommand(sub =>
            sub.setName('pause').setDescription('Поставити на паузу / продовжити')
        )
        .addSubcommand(sub =>
            sub.setName('np').setDescription('Показати поточний трек')
        )
        .addSubcommand(sub =>
            sub.setName('queue').setDescription('Показати чергу треків')
                .addIntegerOption(opt =>
                    opt.setName('page').setDescription('Сторінка черги').setMinValue(1)
                )
        )
        .addSubcommand(sub =>
            sub.setName('volume').setDescription('Змінити гучність')
                .addIntegerOption(opt =>
                    opt.setName('level').setDescription('Гучність (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)
                )
        )
        .addSubcommand(sub =>
            sub.setName('shuffle').setDescription('Перемішати чергу')
        )
        .addSubcommand(sub =>
            sub.setName('loop').setDescription('Режим повтору')
                .addStringOption(opt =>
                    opt.setName('mode').setDescription('Режим повтору')
                        .setRequired(true)
                        .addChoices(
                            { name: 'Вимкнено', value: 'off' },
                            { name: 'Трек', value: 'track' },
                            { name: 'Черга', value: 'queue' },
                            { name: 'Автоплей', value: 'autoplay' }
                        )
                )
        )
        .addSubcommand(sub =>
            sub.setName('remove').setDescription('Видалити трек з черги')
                .addIntegerOption(opt =>
                    opt.setName('position').setDescription('Позиція треку в черзі').setRequired(true).setMinValue(1)
                )
        ),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();

        switch (subcommand) {
            case 'skip': return this.skip(interaction);
            case 'stop': return this.stop(interaction);
            case 'pause': return this.pause(interaction);
            case 'np': return this.nowPlaying(interaction);
            case 'queue': return this.showQueue(interaction);
            case 'volume': return this.setVolume(interaction);
            case 'shuffle': return this.shuffle(interaction);
            case 'loop': return this.setLoop(interaction);
            case 'remove': return this.removeTrack(interaction);
        }
    },

    async skip(interaction) {
        const queue = getQueue(interaction);
        if (!queue) return;

        const currentTrack = queue.currentTrack;
        queue.node.skip();

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setDescription(`⏭️ Пропущено: **${currentTrack.title}**`)
            ]
        });
    },

    async stop(interaction) {
        const queue = getQueue(interaction, { allowPaused: true });
        if (!queue) return;

        queue.delete();

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0xFFA500)
                    .setDescription('⏹️ Музику зупинено, чергу очищено.')
            ]
        });
    },

    async pause(interaction) {
        const queue = getQueue(interaction, { allowPaused: true });
        if (!queue) return;

        const wasPaused = queue.node.isPaused();
        queue.node.setPaused(!wasPaused);

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setDescription(wasPaused ? '▶️ Відтворення продовжено.' : '⏸️ Поставлено на паузу.')
            ]
        });
    },

    async nowPlaying(interaction) {
        const queue = getQueue(interaction, { allowPaused: true });
        if (!queue) return;

        const track = queue.currentTrack;
        const progress = queue.node.getTimestamp();

        const bar = createProgressBar(
            progress?.current?.value || 0,
            progress?.total?.value || 0
        );

        const loopModes = { 0: 'Вимкнено', 1: 'Трек', 2: 'Черга', 3: 'Автоплей' };

        const embed = new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle('🎵 Зараз грає')
            .setDescription(`[${track.title}](${track.url})`)
            .addFields(
                { name: 'Автор', value: track.author || 'Невідомо', inline: true },
                { name: 'Джерело', value: track.source || 'Невідомо', inline: true },
                { name: 'Запросив', value: `${track.requestedBy}`, inline: true },
                { name: 'Прогрес', value: `${progress?.current?.label || '0:00'} ${bar} ${progress?.total?.label || track.duration}` }
            )
            .setThumbnail(track.thumbnail)
            .setFooter({
                text: `Гучність: ${queue.node.volume}% | Повтор: ${loopModes[queue.repeatMode] || 'Вимкнено'}${queue.node.isPaused() ? ' | ⏸️ Пауза' : ''}`
            });

        return interaction.reply({ embeds: [embed] });
    },

    async showQueue(interaction) {
        const queue = getQueue(interaction, { allowPaused: true });
        if (!queue) return;

        const tracks = queue.tracks.toArray();
        const currentTrack = queue.currentTrack;
        const page = (interaction.options.getInteger('page') || 1) - 1;
        const pageSize = 10;
        const totalPages = Math.max(1, Math.ceil(tracks.length / pageSize));
        const currentPage = Math.min(page, totalPages - 1);

        const embed = new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle('📋 Черга треків')
            .setDescription(`**Зараз грає:**\n🎵 [${currentTrack.title}](${currentTrack.url}) — \`${currentTrack.duration}\``);

        if (tracks.length > 0) {
            const start = currentPage * pageSize;
            const pageItems = tracks.slice(start, start + pageSize);

            const queueList = pageItems
                .map((track, i) => `**${start + i + 1}.** [${track.title}](${track.url}) — \`${track.duration}\``)
                .join('\n');

            embed.addFields({ name: 'В черзі', value: queueList });
        } else {
            embed.addFields({ name: 'В черзі', value: '*Черга порожня*' });
        }

        embed.setFooter({
            text: `Сторінка ${currentPage + 1}/${totalPages} | ${tracks.length} треків у черзі`
        });

        return interaction.reply({ embeds: [embed] });
    },

    async setVolume(interaction) {
        const queue = getQueue(interaction, { allowPaused: true });
        if (!queue) return;

        const level = interaction.options.getInteger('level', true);
        queue.node.setVolume(level);

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setDescription(`🔊 Гучність встановлена на **${level}%**`)
            ]
        });
    },

    async shuffle(interaction) {
        const queue = getQueue(interaction);
        if (!queue) return;

        const tracks = queue.tracks.toArray();
        if (tracks.length < 2) {
            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xFF0000)
                        .setDescription('❌ Недостатньо треків для перемішування!')
                ],
                ephemeral: true
            });
        }

        queue.tracks.shuffle();

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setDescription(`🔀 Чергу перемішано! (${tracks.length} треків)`)
            ]
        });
    },

    async setLoop(interaction) {
        const queue = getQueue(interaction, { allowPaused: true });
        if (!queue) return;

        const mode = interaction.options.getString('mode', true);
        const modes = {
            off: QueueRepeatMode.OFF,
            track: QueueRepeatMode.TRACK,
            queue: QueueRepeatMode.QUEUE,
            autoplay: QueueRepeatMode.AUTOPLAY
        };

        const modeNames = {
            off: 'Вимкнено',
            track: '🔂 Повтор треку',
            queue: '🔁 Повтор черги',
            autoplay: '📻 Автоплей'
        };

        queue.setRepeatMode(modes[mode]);

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setDescription(`Режим повтору: **${modeNames[mode]}**`)
            ]
        });
    },

    async removeTrack(interaction) {
        const queue = getQueue(interaction);
        if (!queue) return;

        const position = interaction.options.getInteger('position', true);
        const tracks = queue.tracks.toArray();

        if (position > tracks.length) {
            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xFF0000)
                        .setDescription(`❌ В черзі тільки ${tracks.length} треків!`)
                ],
                ephemeral: true
            });
        }

        const removed = tracks[position - 1];
        queue.removeTrack(position - 1);

        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setDescription(`🗑️ Видалено: **${removed.title}**`)
            ]
        });
    }
};
