const { ActivityType, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const TWITCH_PURPLE = 0x9146FF;
const VERIFY_DELAY_MS = 5 * 60 * 1000;
const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const TWITCH_STREAMS_URL = 'https://api.twitch.tv/helix/streams';

const pendingVerifications = new Map();
const announcedStreams = new Map();
let appAccessToken = {
    value: process.env.TWITCH_ACCESS_TOKEN || null,
    expiresAt: process.env.TWITCH_ACCESS_TOKEN ? Number.MAX_SAFE_INTEGER : 0
};

function getConfig() {
    const configPath = path.join(__dirname, '../config.json'); // njsscan-ignore: node_path_construction
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function parseTwitchUrl(rawUrl) {
    if (!rawUrl) return null;

    try {
        const url = new URL(rawUrl);
        const hostname = url.hostname.replace(/^www\./, '').toLowerCase();
        if (hostname !== 'twitch.tv') return null;

        const [login] = url.pathname.split('/').filter(Boolean);
        if (!login || !/^[a-z0-9_]{1,25}$/i.test(login)) return null;

        const normalizedLogin = login.toLowerCase();
        const ignoredPaths = new Set([
            'directory',
            'videos',
            'clip',
            'clips',
            'team',
            'popout',
            'downloads',
            'store',
            'turbo',
            'subscriptions'
        ]);
        if (ignoredPaths.has(normalizedLogin)) return null;

        return {
            login: normalizedLogin,
            url: `https://www.twitch.tv/${normalizedLogin}`
        };
    } catch (error) {
        return null;
    }
}

function getTwitchStreamData(presence) {
    if (!presence?.activities?.length) return null;

    for (const activity of presence.activities) {
        if (activity.type !== ActivityType.Streaming) continue;

        const twitch = parseTwitchUrl(activity.url);
        if (!twitch) continue;

        return {
            ...twitch,
            title: activity.details || activity.name || 'Twitch трансляція',
            category: activity.state || null,
            presenceStartedAt: activity.createdTimestamp || Date.now()
        };
    }

    return null;
}

function getPresenceStreamKey(streamData) {
    return `${streamData.login}:${streamData.presenceStartedAt}`;
}

function getEnv(name) {
    return process.env[name]?.trim();
}

async function getAppAccessToken() {
    if (appAccessToken.value && appAccessToken.expiresAt > Date.now() + 60 * 1000) {
        return appAccessToken.value;
    }

    const clientId = getEnv('TWITCH_CLIENT_ID');
    const clientSecret = getEnv('TWITCH_CLIENT_SECRET');

    if (!clientId || !clientSecret) {
        throw new Error('TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET are required for live stream verification.');
    }

    const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials'
    });

    const response = await fetch(TWITCH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
    });

    const payload = await response.json().catch(() => ({}));

    if (!response.ok || !payload.access_token) {
        throw new Error(`Failed to get Twitch app access token: ${response.status} ${payload.message || response.statusText}`);
    }

    appAccessToken = {
        value: payload.access_token,
        expiresAt: Date.now() + Math.max(0, (payload.expires_in || 3600) - 60) * 1000
    };

    return appAccessToken.value;
}

async function fetchLiveStream(login, canRetry = true) {
    const clientId = getEnv('TWITCH_CLIENT_ID');
    if (!clientId) {
        throw new Error('TWITCH_CLIENT_ID is required for live stream verification.');
    }

    const token = await getAppAccessToken();
    const url = new URL(TWITCH_STREAMS_URL);
    url.searchParams.set('user_login', login);

    const response = await fetch(url, {
        headers: {
            Authorization: `Bearer ${token}`,
            'Client-Id': clientId
        }
    });

    if (response.status === 401 && canRetry && getEnv('TWITCH_CLIENT_SECRET') && !getEnv('TWITCH_ACCESS_TOKEN')) {
        appAccessToken = { value: null, expiresAt: 0 };
        return fetchLiveStream(login, false);
    }

    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(`Failed to verify Twitch stream: ${response.status} ${payload.message || response.statusText}`);
    }

    const stream = payload.data?.[0];
    return stream?.type === 'live' ? stream : null;
}

function resolveAnnouncementChannelId(config) {
    return config.channels?.twitchStreams ||
        config.channels?.streamAnnouncements ||
        config.channels?.commandsAllowed ||
        config.channels?.serverLogs;
}

async function resolveAnnouncementChannel(guild, channelId) {
    if (!channelId) return null;

    const cachedChannel = guild.channels.cache.get(channelId);
    if (cachedChannel?.isTextBased()) return cachedChannel;

    const fetchedChannel = await guild.channels.fetch(channelId).catch(() => null);
    if (fetchedChannel?.isTextBased()) return fetchedChannel;

    return null;
}

function formatViewerCount(viewerCount) {
    return new Intl.NumberFormat('uk-UA').format(viewerCount || 0);
}

function formatStartedAt(startedAt) {
    const timestamp = Math.floor(new Date(startedAt).getTime() / 1000);
    if (!Number.isFinite(timestamp)) return 'Невідомо';

    return `<t:${timestamp}:F>\n<t:${timestamp}:R>`;
}

function resolvePreviewUrl(stream, login) {
    const thumbnailUrl = stream.thumbnail_url ||
        `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-{width}x{height}.jpg`;

    const previewUrl = thumbnailUrl
        .replace('{width}', '1280')
        .replace('{height}', '720');

    const separator = previewUrl.includes('?') ? '&' : '?';
    return `${previewUrl}${separator}cb=${Date.now()}`;
}

function buildStreamEmbed(presence, streamData, liveStream) {
    const member = presence.member;
    const user = presence.user || member?.user;
    const displayName = member?.displayName || user?.username || 'Учасник';
    const avatarUrl = user?.displayAvatarURL({ size: 256, dynamic: true }) ||
        member?.displayAvatarURL({ size: 256, dynamic: true });
    const streamUrl = `https://www.twitch.tv/${liveStream.user_login || streamData.login}`;
    const previewUrl = resolvePreviewUrl(liveStream, streamData.login);
    const author = { name: `${displayName} починає трансляцію на Twitch` };

    if (avatarUrl) author.iconURL = avatarUrl;

    const embed = new EmbedBuilder()
        .setColor(TWITCH_PURPLE)
        .setAuthor(author)
        .setTitle(liveStream.title || streamData.title)
        .setURL(streamUrl)
        .setDescription(`[Відкрити трансляцію](${streamUrl})`)
        .setImage(previewUrl)
        .setTimestamp(new Date(liveStream.started_at));

    embed.addFields(
        {
            name: 'Глядачів',
            value: formatViewerCount(liveStream.viewer_count),
            inline: true
        },
        {
            name: 'Почалась',
            value: formatStartedAt(liveStream.started_at),
            inline: true
        }
    );

    if (liveStream.game_name || streamData.category) {
        embed.addFields({
            name: 'Категорія',
            value: liveStream.game_name || streamData.category,
            inline: true
        });
    }

    return embed;
}

async function announceStream(presence, streamData, liveStream, config) {
    const channelId = resolveAnnouncementChannelId(config);
    const channel = await resolveAnnouncementChannel(presence.guild, channelId);

    if (!channel) {
        console.warn('[TwitchStream] Announcement channel not found or is not text-based.');
        return;
    }

    const embed = buildStreamEmbed(presence, streamData, liveStream);
    await channel.send({ embeds: [embed] });
}

function clearPendingVerification(userId) {
    const pending = pendingVerifications.get(userId);
    if (!pending) return;

    clearTimeout(pending.timeout);
    pendingVerifications.delete(userId);
}

async function verifyAndAnnounceStream({ client, guildId, userId, presenceKey, streamData }) {
    const pending = pendingVerifications.get(userId);
    if (!pending || pending.presenceKey !== presenceKey) return;

    pendingVerifications.delete(userId);

    try {
        const config = getConfig();
        if (config.features?.twitchStreamNotifications === false) return;

        const guild = client.guilds.cache.get(guildId) ||
            await client.guilds.fetch(guildId).catch(() => null);
        if (!guild) return;

        const currentPresence = guild.presences.cache.get(userId);
        const currentStreamData = getTwitchStreamData(currentPresence);

        if (!currentStreamData || currentStreamData.login !== streamData.login) {
            return;
        }

        const liveStream = await fetchLiveStream(streamData.login);
        if (!liveStream) return;

        const streamKey = liveStream.id || `${liveStream.user_login}:${liveStream.started_at}`;
        if (announcedStreams.get(userId) === streamKey) return;

        announcedStreams.set(userId, streamKey);
        await announceStream(currentPresence, currentStreamData, liveStream, config);
    } catch (error) {
        console.error('[TwitchStream] Failed to verify stream before announcement:', error);
    }
}

function scheduleStreamVerification(newPresence, streamData) {
    const userId = newPresence.userId;
    const presenceKey = getPresenceStreamKey(streamData);
    const pending = pendingVerifications.get(userId);

    if (pending?.presenceKey === presenceKey) return;

    clearPendingVerification(userId);

    const timeout = setTimeout(() => {
        verifyAndAnnounceStream({
            client: newPresence.client,
            guildId: newPresence.guild.id,
            userId,
            presenceKey,
            streamData
        });
    }, VERIFY_DELAY_MS);

    timeout.unref?.();
    pendingVerifications.set(userId, { presenceKey, timeout });
}

async function handlePresenceUpdate(newPresence) {
    if (!newPresence?.guild) return;

    const config = getConfig();
    if (config.features?.twitchStreamNotifications === false) return;
    if (config.guildId && newPresence.guild.id !== config.guildId) return;

    const user = newPresence.user || newPresence.member?.user;
    if (user?.bot) return;

    const userId = newPresence.userId;
    const streamData = getTwitchStreamData(newPresence);
    if (!streamData) {
        clearPendingVerification(userId);
        return;
    }

    scheduleStreamVerification(newPresence, streamData);
}

module.exports = {
    handlePresenceUpdate,
    fetchLiveStream,
    getTwitchStreamData,
    parseTwitchUrl
};
