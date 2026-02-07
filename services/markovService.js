/**
 * Markov Chain Service - Markinim-style implementation
 * Uses START/END markers and word transition probabilities
 * Features: anti-flood, configurable percentage, reply detection
 */

const db = require('../db');

// Special markers
const START = '__START__';
const END = '__END__';

// Configuration
const KEEP_LAST = 1500;
const CACHE_TIMEOUT = 30 * 60 * 1000; // 30 minutes

// Default markov config (can be overridden via getConfig)
const DEFAULT_CONFIG = {
    percentage: 30,
    alwaysReplyToReplies: true,
    antiFloodRate: 10,
    antiFloodSeconds: 30
};

// In-memory Markov chain
let chain = new Map(); // word -> Map(nextWord -> count)
let lastCacheTime = 0;
let initialized = false;

// Anti-flood tracking: channelId -> [timestamp, timestamp, ...]
const antiFlood = new Map();

/**
 * Initialize the service
 */
async function init() {
    try {
        // Drop old incompatible table and recreate
        // This is a one-time migration
        try {
            const check = await db.query(`
                SELECT column_name FROM information_schema.columns 
                WHERE table_name = 'markov_messages' AND column_name = 'text'
            `);
            if (check.rows.length === 0) {
                console.log('[Markov] Migrating: dropping old table...');
                await db.query('DROP TABLE IF EXISTS markov_messages');
                await db.query('DROP TABLE IF EXISTS markov_data');
                await db.query('DROP TABLE IF EXISTS markov_chain');
            }
        } catch (e) {
            // Table doesn't exist, that's fine
        }

        await db.query(`
            CREATE TABLE IF NOT EXISTS markov_messages (
                id SERIAL PRIMARY KEY,
                text TEXT NOT NULL,
                text_hash TEXT UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await db.query(`
            CREATE INDEX IF NOT EXISTS idx_markov_created 
            ON markov_messages(created_at DESC)
        `);

        await refillChain();

        initialized = true;
        console.log(`[Markov] Initialized with ${chain.size} unique words`);
    } catch (error) {
        console.error('[Markov] Failed to initialize:', error);
    }
}

/**
 * Simple hash for deduplication
 */
function hashText(text) {
    let hash = 0;
    const str = text.toLowerCase().trim();
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash = hash & hash;
    }
    return hash.toString(16);
}

/**
 * Load messages from DB into chain
 */
async function refillChain() {
    try {
        const result = await db.query(`
            SELECT text FROM markov_messages 
            ORDER BY created_at DESC 
            LIMIT $1
        `, [KEEP_LAST]);

        chain = new Map(); // Create new map instead of clearing

        for (const row of result.rows) {
            addSample(row.text);
        }

        lastCacheTime = Date.now();
        console.log(`[Markov] Loaded ${result.rows.length} messages, ${chain.size} unique words`);
    } catch (error) {
        console.error('[Markov] refillChain error:', error);
    }
}

/**
 * Check if database is empty
 */
async function isEmpty() {
    try {
        const result = await db.query('SELECT COUNT(*) FROM markov_messages');
        return parseInt(result.rows[0].count, 10) === 0;
    } catch {
        return true;
    }
}

/**
 * Tokenize text into words
 */
function tokenize(text) {
    return text
        .toLowerCase()
        .replace(/https?:\/\/\S+/gi, '')      // URLs
        .replace(/<@!?\d+>/g, '')              // Discord user mentions
        .replace(/<#\d+>/g, '')                // Channel mentions
        .replace(/<@&\d+>/g, '')               // Role mentions
        .replace(/<a?:\w+:\d+>/g, '')          // Custom emojis
        .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')   // Keep letters, numbers, apostrophes, hyphens
        .split(/\s+/)
        .filter(w => w.length > 0 && w.length < 50);
}

/**
 * Add sample to in-memory chain (markinim's addSample)
 */
function addSample(text) {
    const words = tokenize(text);
    if (words.length === 0) return;

    // Build: START -> word1 -> word2 -> ... -> wordN -> END
    const tokens = [START, ...words, END];

    for (let i = 0; i < tokens.length - 1; i++) {
        const word = tokens[i];
        const nextWord = tokens[i + 1];

        if (!chain.has(word)) {
            chain.set(word, new Map());
        }
        const transitions = chain.get(word);
        transitions.set(nextWord, (transitions.get(nextWord) || 0) + 1);
    }
}

/**
 * Train on new message
 */
async function train(text) {
    if (!initialized) return;

    const trimmed = text?.trim();
    if (!trimmed || trimmed.length < 2) return;

    const textHash = hashText(trimmed);

    try {
        // Insert with deduplication
        const result = await db.query(`
            INSERT INTO markov_messages (text, text_hash) 
            VALUES ($1, $2)
            ON CONFLICT (text_hash) DO NOTHING
            RETURNING id
        `, [trimmed, textHash]);

        // Only add to chain if it was actually inserted (not a duplicate)
        if (result.rows.length > 0) {
            addSample(trimmed);
        }

        // Prune old messages periodically
        const countResult = await db.query('SELECT COUNT(*) FROM markov_messages');
        const count = parseInt(countResult.rows[0].count, 10);

        if (count > KEEP_LAST + 100) { // Prune in batches of 100
            await db.query(`
                DELETE FROM markov_messages
                WHERE id IN (
                    SELECT id FROM markov_messages
                    ORDER BY created_at ASC
                    LIMIT $1
                )
            `, [count - KEEP_LAST]);
        }

    } catch (error) {
        console.error('[Markov] Training error:', error);
    }
}

/**
 * Check if channel is flooding (markinim anti-flood)
 * @param {string} channelId - Channel ID
 * @param {object} config - Markov config
 * @returns {boolean} - True if flooding
 */
function isFlood(channelId, config = {}) {
    const rate = config.antiFloodRate || DEFAULT_CONFIG.antiFloodRate;
    const seconds = config.antiFloodSeconds || DEFAULT_CONFIG.antiFloodSeconds;
    const now = Date.now();
    const windowMs = seconds * 1000;

    if (!antiFlood.has(channelId)) {
        antiFlood.set(channelId, [now]);
        return false;
    }

    let timestamps = antiFlood.get(channelId);
    // Filter out old timestamps
    timestamps = timestamps.filter(t => now - t < windowMs);
    timestamps.push(now);
    antiFlood.set(channelId, timestamps);

    return timestamps.length > rate;
}

/**
 * Clean up old anti-flood entries (call periodically)
 */
function cleanupAntiFlood() {
    const now = Date.now();
    const maxAge = 60 * 1000; // 60 seconds
    for (const [channelId, timestamps] of antiFlood.entries()) {
        const filtered = timestamps.filter(t => now - t < maxAge);
        if (filtered.length === 0) {
            antiFlood.delete(channelId);
        } else {
            antiFlood.set(channelId, filtered);
        }
    }
}

// Clean up anti-flood every 30 seconds
setInterval(cleanupAntiFlood, 30 * 1000);

/**
 * Determine if bot should respond (markinim-style percentage)
 * Logic matches markinim: percentage check happens FIRST, then anti-flood
 * This means only messages that would trigger a response count towards flood limit
 * @param {object} options - { channelId, isMentioned, isReplyToBot, config }
 * @returns {boolean}
 */
function shouldRespond({ channelId, isMentioned = false, isReplyToBot = false, config = {} }) {
    let percentage = config.percentage ?? DEFAULT_CONFIG.percentage;

    // Double percentage when replying to bot (markinim behavior)
    if (isReplyToBot) {
        percentage *= 2;
    }

    // Cap at 100%
    percentage = Math.min(percentage, 100);

    // Check if this message would trigger a response based on percentage
    const passesPercentage = Math.random() * 100 < percentage;

    // Always reply to bot replies if configured
    const shouldAlwaysReplyToBot = isReplyToBot &&
        (config.alwaysReplyToReplies ?? DEFAULT_CONFIG.alwaysReplyToReplies) &&
        percentage > 0;

    // If not mentioned, not forced reply, and percentage fails - don't respond
    // (and importantly, don't count towards anti-flood)
    if (!passesPercentage && !shouldAlwaysReplyToBot && !isMentioned) {
        return false;
    }

    // At this point, we WOULD respond - now check anti-flood
    // This call also increments the flood counter (markinim behavior)
    if (isFlood(channelId, config)) {
        return false;
    }

    return true;
}

/**
 * Generate text using Markov Chain (markinim's generate)
 * @param {string} [startWord] - Optional word to start generation with
 */
async function generate(startWord = null) {
    if (!initialized) return null;

    // Refresh cache if stale (but don't block generation)
    if (Date.now() - lastCacheTime > CACHE_TIMEOUT) {
        refillChain().catch(e => console.error('[Markov] Background refresh error:', e));
        lastCacheTime = Date.now(); // Prevent multiple refreshes
    }

    const words = [];
    let currentWord = START;
    const maxLength = 50;

    // If startWord provided, try to use it
    if (startWord) {
        const lowerStart = startWord.toLowerCase();
        if (chain.has(lowerStart)) {
            words.push(lowerStart);
            currentWord = lowerStart;
        } else {
            // Try to find partial match
            for (const key of chain.keys()) {
                if (key !== START && key !== END && key.startsWith(lowerStart)) {
                    words.push(key);
                    currentWord = key;
                    break;
                }
            }
        }
    }

    // If no startWord or not found, check START transitions
    if (words.length === 0) {
        const startTransitions = chain.get(START);
        if (!startTransitions || startTransitions.size === 0) return null;
    }

    for (let i = 0; i < maxLength; i++) {
        const transitions = chain.get(currentWord);
        if (!transitions || transitions.size === 0) break;

        // Weighted random selection
        const total = Array.from(transitions.values()).reduce((a, b) => a + b, 0);
        let rand = Math.random() * total;

        let nextWord = null;
        for (const [word, count] of transitions) {
            rand -= count;
            if (rand <= 0) {
                nextWord = word;
                break;
            }
        }

        if (!nextWord || nextWord === END) break;

        words.push(nextWord);
        currentWord = nextWord;
    }

    if (words.length === 0) return null;

    // Capitalize first letter
    let result = words.join(' ');
    result = result.charAt(0).toUpperCase() + result.slice(1);

    return result;
}

/**
 * Backfill from channel history
 */
async function backfill(channel) {
    try {
        console.log(`[Markov] Starting backfill from ${channel.name}`);

        let lastId = null;
        let count = 0;
        let added = 0;

        while (count < KEEP_LAST) {
            const opts = { limit: 100 };
            if (lastId) opts.before = lastId;

            const messages = await channel.messages.fetch(opts);
            if (messages.size === 0) break;

            for (const [, msg] of messages) {
                if (msg.author.bot || !msg.content) continue;
                count++;

                const hash = hashText(msg.content);
                const result = await db.query(`
                    INSERT INTO markov_messages (text, text_hash) 
                    VALUES ($1, $2)
                    ON CONFLICT (text_hash) DO NOTHING
                    RETURNING id
                `, [msg.content, hash]);

                if (result.rows.length > 0) {
                    addSample(msg.content);
                    added++;
                }

                if (count >= KEEP_LAST) break;
            }

            lastId = messages.last()?.id;
            await new Promise(r => setTimeout(r, 50));
        }

        console.log(`[Markov] Backfill: ${count} checked, ${added} added`);
    } catch (error) {
        console.error('[Markov] Backfill error:', error);
    }
}

/**
 * Get statistics
 */
async function getStats() {
    try {
        const result = await db.query('SELECT COUNT(*) FROM markov_messages');
        return {
            messages: parseInt(result.rows[0].count, 10),
            uniqueWords: chain.size
        };
    } catch {
        return { messages: 0, uniqueWords: 0 };
    }
}

module.exports = {
    init,
    isEmpty,
    train,
    generate,
    backfill,
    getStats,
    shouldRespond,
    isFlood,
    DEFAULT_CONFIG
};
