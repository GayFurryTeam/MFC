const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { useMainPlayer } = require('discord-player');

const CUSTOM_CHANNELS_CATEGORY_ID = '1285329773853413417';

module.exports = {
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Програти музику з YouTube, Spotify, SoundCloud, Apple Music, Deezer або URL')
        .addStringOption(option =>
            option
                .setName('query')
                .setDescription('Назва пісні, URL або посилання на плейліст')
                .setRequired(true)
                .setAutocomplete(true)
        ),

    async autocomplete(interaction) {
        const player = useMainPlayer();
        const query = interaction.options.getFocused();

        if (!query || query.length < 3) return interaction.respond([]);

        try {
            const results = await player.search(query, {
                requestedBy: interaction.user
            });

            const options = results.tracks
                .slice(0, 10)
                .map(track => ({
                    name: `${track.title} — ${track.author}`.slice(0, 100),
                    value: track.url
                }));

            return interaction.respond(options);
        } catch {
            return interaction.respond([]);
        }
    },

    async execute(interaction) {
        const member = interaction.member;

        if (!member.voice.channel) {
            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xFF0000)
                        .setDescription('❌ Ви повинні бути в голосовому каналі!')
                ],
                ephemeral: true
            });
        }

        if (member.voice.channel.parentId !== CUSTOM_CHANNELS_CATEGORY_ID) {
            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xFF0000)
                        .setDescription('❌ Музику можна програвати тільки в голосових каналах музичної категорії!')
                ],
                ephemeral: true
            });
        }

        const botVoice = interaction.guild.members.me.voice.channel;
        if (botVoice && botVoice.id !== member.voice.channel.id) {
            return interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xFF0000)
                        .setDescription('❌ Я вже граю музику в іншому каналі!')
                ],
                ephemeral: true
            });
        }

        await interaction.deferReply();

        const player = useMainPlayer();
        const query = interaction.options.getString('query', true);

        try {
            const result = await player.play(member.voice.channel, query, {
                requestedBy: interaction.user,
                nodeOptions: {
                    metadata: {
                        channel: interaction.channel,
                        requestedBy: interaction.user
                    },
                    selfDeaf: true,
                    leaveOnEmpty: true,
                    leaveOnEmptyCooldown: 60000,
                    leaveOnEnd: true,
                    leaveOnEndCooldown: 60000,
                    bufferingTimeout: 15000,
                    connectionTimeout: 20000
                }
            });

            const { track, searchResult } = result;
            const isPlaylist = searchResult.hasPlaylist();

            if (isPlaylist) {
                const playlist = searchResult.playlist;
                const embed = new EmbedBuilder()
                    .setColor(0x00FF00)
                    .setTitle('📋 Плейліст додано до черги')
                    .setDescription(`[${playlist.title}](${playlist.url})`)
                    .addFields(
                        { name: 'Треків', value: `${playlist.tracks.length}`, inline: true },
                        { name: 'Джерело', value: playlist.source || 'Невідомо', inline: true },
                        { name: 'Запросив', value: `${interaction.user}`, inline: true }
                    )
                    .setThumbnail(playlist.thumbnail?.url || playlist.tracks[0]?.thumbnail || null)
                    .setTimestamp();

                // Mark first track so playerStart doesn't duplicate the notification
                if (playlist.tracks.length > 0) {
                    playlist.tracks[0]._silentStart = true;
                }

                return interaction.editReply({ embeds: [embed] });
            }

            // Check if this track started playing immediately (queue was empty)
            const queue = player.nodes.get(interaction.guildId);
            const isNowPlaying = queue && queue.currentTrack?.id === track.id && queue.tracks.size === 0;

            if (isNowPlaying) {
                // Mark so playerStart event doesn't send a duplicate
                track._silentStart = true;

                const embed = new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setTitle('🎵 Зараз грає')
                    .setDescription(`[${track.title}](${track.url})`)
                    .addFields(
                        { name: 'Автор', value: track.author || 'Невідомо', inline: true },
                        { name: 'Тривалість', value: track.duration || 'Live', inline: true },
                        { name: 'Джерело', value: track.source || 'Невідомо', inline: true }
                    )
                    .setThumbnail(track.thumbnail)
                    .setTimestamp();

                return interaction.editReply({ embeds: [embed] });
            }

            const embed = new EmbedBuilder()
                .setColor(0x00FF00)
                .setTitle('🎵 Додано до черги')
                .setDescription(`[${track.title}](${track.url})`)
                .addFields(
                    { name: 'Автор', value: track.author || 'Невідомо', inline: true },
                    { name: 'Тривалість', value: track.duration || 'Live', inline: true },
                    { name: 'Джерело', value: track.source || 'Невідомо', inline: true }
                )
                .setThumbnail(track.thumbnail)
                .setTimestamp();

            return interaction.editReply({ embeds: [embed] });
        } catch (error) {
            console.error('[Play Error]', error);
            return interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0xFF0000)
                        .setDescription('❌ Не вдалося знайти або відтворити цей трек.')
                ]
            });
        }
    }
};
