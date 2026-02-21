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
let reverseChain = new Map(); // word -> Map(prevWord -> count) for retrograde
let wordFreq = new Map(); // word -> total count (for IDF weighting)
let totalWords = 0;
let lastCacheTime = 0;
let initialized = false;

// Anti-flood tracking: channelId -> [timestamp, timestamp, ...]
const antiFlood = new Map();

// Quality filters - boring/filler words to penalize
const FILLER_WORDS = new Set([
    'і', 'а', 'в', 'на', 'з', 'у', 'до', 'та', 'що', 'як', 'це', 'є', 'за', 'не',
    'and', 'the', 'a', 'to', 'of', 'in', 'is', 'it', 'that', 'for', 'on', 'with'
]);

// Words that make bad starts
const BAD_STARTS = new Set(['і', 'а', 'та', 'але', 'and', 'but', 'or', 'the']);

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

        // Clear all chain structures
        chain = new Map();
        reverseChain = new Map();
        wordFreq = new Map();
        totalWords = 0;

        for (const row of result.rows) {
            addSample(row.text);
        }

        lastCacheTime = Date.now();
        console.log(`[Markov] Loaded ${result.rows.length} messages, ${chain.size} fwd keys, ${reverseChain.size} rev keys`);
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
 * Tokenize text into words - improved version
 * Preserves sentence boundaries and handles punctuation better
 */
function tokenize(text) {
    // First, clean Discord-specific content
    let cleaned = text
        .replace(/https?:\/\/\S+/gi, '')      // URLs
        .replace(/<@!?\d+>/g, '')              // Discord user mentions
        .replace(/<#\d+>/g, '')                // Channel mentions
        .replace(/<@&\d+>/g, '')               // Role mentions
        .replace(/<a?:\w+:\d+>/g, '')          // Custom emojis
        .trim();

    if (!cleaned) return [];

    // Normalize multiple spaces
    cleaned = cleaned.replace(/\s+/g, ' ');

    // Split into words, keeping sentence-ending punctuation attached
    const words = [];
    const tokens = cleaned.split(/\s+/);

    for (const token of tokens) {
        if (!token) continue;

        // Clean the token but preserve some punctuation
        let word = token.toLowerCase();

        // Check if ends with sentence punctuation
        const endsWithPunct = /[.!?]$/.test(word);

        // Remove non-word chars except apostrophes and hyphens
        word = word.replace(/[^\p{L}\p{N}'-]/gu, '');

        if (word.length > 0 && word.length < 50) {
            // Add sentence end marker after punctuation
            if (endsWithPunct) {
                words.push(word);
                words.push('__SENT__'); // Sentence boundary marker
            } else {
                words.push(word);
            }
        }
    }

    return words;
}

/**
 * Create bigram key from two words
 */
function bigramKey(w1, w2) {
    return `${w1}\x00${w2}`;
}

/**
 * Add sample to in-memory chain - ADVANCED version
 * Builds: forward chain (bigrams), reverse chain (for retrograde), word frequencies (for IDF)
 */
function addSample(text) {
    const words = tokenize(text);
    if (words.length < 2) return;

    // Filter out sentence markers for validation
    const realWords = words.filter(w => w !== '__SENT__');
    if (realWords.length < 2) return;

    // Track word frequencies for IDF weighting
    for (const word of realWords) {
        if (word !== START && word !== END) {
            wordFreq.set(word, (wordFreq.get(word) || 0) + 1);
            totalWords++;
        }
    }

    // Build forward chain with START markers
    const tokens = [START, START, ...words, END];

    for (let i = 0; i < tokens.length - 2; i++) {
        const prev2 = tokens[i];
        const prev1 = tokens[i + 1];
        const next = tokens[i + 2];

        // Skip sentence boundaries
        if (prev1 === '__SENT__' || prev2 === '__SENT__' || next === '__SENT__') continue;

        // Forward unigram: prev1 -> next
        if (!chain.has(prev1)) chain.set(prev1, new Map());
        const uniTrans = chain.get(prev1);
        uniTrans.set(next, (uniTrans.get(next) || 0) + 1);

        // Forward bigram: (prev2, prev1) -> next
        const bKey = bigramKey(prev2, prev1);
        if (!chain.has(bKey)) chain.set(bKey, new Map());
        const biTrans = chain.get(bKey);
        biTrans.set(next, (biTrans.get(next) || 0) + 1);

        // REVERSE unigram: next <- prev1 (for retrograde)
        if (!reverseChain.has(next)) reverseChain.set(next, new Map());
        const revTrans = reverseChain.get(next);
        revTrans.set(prev1, (revTrans.get(prev1) || 0) + 1);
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
 * Calculate IDF-based weight for a word (rarer words = higher weight)
 * Uses log-based IDF similar to TF-IDF
 */
function getWordWeight(word, count, temperature) {
    // Base weight from transition count
    let weight = Math.pow(count, 1 / temperature);

    // IDF boost: log-based (standard TF-IDF approach)
    if (totalWords > 100 && wordFreq.has(word)) {
        const freq = wordFreq.get(word);
        // Classic IDF with smoothing: log(N / (1 + df))
        const idf = Math.log(totalWords / (1 + freq));
        // Normalize to 0.6-1.5 range (not too aggressive)
        const idfBoost = Math.max(0.6, Math.min(1.5, 0.5 + idf / 5));
        weight *= idfBoost;
    }

    // Penalize filler words
    if (FILLER_WORDS.has(word)) {
        weight *= 0.4;
    }

    return weight;
}

/**
 * Weighted random selection with IDF scoring
 */
function weightedSelect(transitions, temperature = 1.0) {
    const entries = Array.from(transitions.entries()).filter(([w]) => w !== '__SENT__');
    if (entries.length === 0) return null;

    // Calculate weights with IDF
    const weighted = entries.map(([word, count]) => ({
        word,
        weight: getWordWeight(word, count, temperature)
    }));

    const total = weighted.reduce((a, b) => a + b.weight, 0);
    let rand = Math.random() * total;

    for (const { word, weight } of weighted) {
        rand -= weight;
        if (rand <= 0) return word;
    }

    return weighted[weighted.length - 1].word;
}

/**
 * Generate ending using retrograde (backwards from END)
 */
function generateRetrograde(maxWords = 10) {
    const words = [];
    let current = END;

    for (let i = 0; i < maxWords; i++) {
        const revTrans = reverseChain.get(current);
        if (!revTrans || revTrans.size === 0) break;

        const prev = weightedSelect(revTrans, 1.2); // Slightly higher temp for variety
        if (!prev || prev === START) break;

        words.unshift(prev); // Add to front
        current = prev;
    }

    return words;
}

/**
 * Quality score for generated text (higher = better)
 */
function qualityScore(words) {
    if (words.length < 2) return 0;

    let score = words.length * 2; // Base: longer is better (up to a point)

    // Penalize bad starts
    if (BAD_STARTS.has(words[0])) score -= 5;

    // Penalize too many fillers
    const fillerCount = words.filter(w => FILLER_WORDS.has(w)).length;
    const fillerRatio = fillerCount / words.length;
    if (fillerRatio > 0.5) score -= 10;

    // Penalize repetition
    const unique = new Set(words).size;
    const repetitionRatio = unique / words.length;
    if (repetitionRatio < 0.7) score -= 8;

    // Bonus for medium length (5-15 words is ideal)
    if (words.length >= 5 && words.length <= 15) score += 5;

    return score;
}

/**
 * Generate text using Markov Chain - ADVANCED version
 * Features: IDF-weighted selection, retrograde endings, quality filtering
 * @param {string} [startWord] - Optional word to start generation with
 * @param {number} [temperature=1.0] - Controls randomness (0.5=focused, 1.0=normal, 2.0=chaotic)
 */
async function generate(startWord = null, temperature = 1.0) {
    if (!initialized) return null;

    // Refresh cache if stale
    if (Date.now() - lastCacheTime > CACHE_TIMEOUT) {
        refillChain().catch(e => console.error('[Markov] Background refresh error:', e));
        lastCacheTime = Date.now();
    }

    // Try multiple generations and pick best quality
    const candidates = [];
    const attempts = 3;

    for (let attempt = 0; attempt < attempts; attempt++) {
        const words = [];
        let prev2 = START;
        let prev1 = START;
        const maxLength = 50;
        const minLength = 3;

        // 30% chance: use retrograde for ending, then fill beginning
        const useRetrograde = Math.random() < 0.3 && reverseChain.size > 0;
        let retroEnding = [];

        if (useRetrograde && !startWord) {
            retroEnding = generateRetrograde(8);
        }

        // Handle startWord
        if (startWord) {
            const lowerStart = startWord.toLowerCase();
            if (chain.has(lowerStart) && !BAD_STARTS.has(lowerStart)) {
                words.push(lowerStart);
                prev1 = lowerStart;
            } else {
                // Find partial match, avoiding bad starts
                for (const key of chain.keys()) {
                    if (key !== START && key !== END && !key.includes('\x00') &&
                        key.startsWith(lowerStart) && !BAD_STARTS.has(key)) {
                        words.push(key);
                        prev1 = key;
                        break;
                    }
                }
            }
        }

        // Get start transitions
        if (words.length === 0) {
            const startKey = bigramKey(START, START);
            let startTrans = chain.get(startKey) || chain.get(START);
            if (!startTrans || startTrans.size === 0) continue;

            // Filter bad starts from initial selection
            const goodStarts = new Map();
            for (const [word, count] of startTrans) {
                if (!BAD_STARTS.has(word) && word !== END) {
                    goodStarts.set(word, count);
                }
            }
            if (goodStarts.size > 0) startTrans = goodStarts;

            const firstWord = weightedSelect(startTrans, temperature);
            if (!firstWord || firstWord === END) continue;
            words.push(firstWord);
            prev1 = firstWord;
        }

        // Generate middle
        const targetLength = useRetrograde ? maxLength - retroEnding.length : maxLength;

        for (let i = 0; i < targetLength; i++) {
            // Check if we should connect to retrograde ending
            if (useRetrograde && retroEnding.length > 0 && words.length >= minLength) {
                // Try to find connection point
                if (chain.has(prev1)) {
                    const trans = chain.get(prev1);
                    if (trans.has(retroEnding[0])) {
                        words.push(...retroEnding);
                        break;
                    }
                }
            }

            // Try bigram, fallback to unigram
            const bKey = bigramKey(prev2, prev1);
            let transitions = chain.get(bKey);
            if (!transitions || transitions.size < 2) {
                transitions = chain.get(prev1);
            }
            if (!transitions || transitions.size === 0) break;

            const nextWord = weightedSelect(transitions, temperature);

            if (!nextWord || nextWord === END) {
                if (words.length >= minLength) break;
                // Try unigram fallback
                transitions = chain.get(prev1);
                if (transitions) {
                    for (const [word] of transitions) {
                        if (word !== END && word !== '__SENT__') {
                            words.push(word);
                            prev2 = prev1;
                            prev1 = word;
                            break;
                        }
                    }
                }
                if (words.length >= minLength) break;
                continue;
            }

            words.push(nextWord);
            prev2 = prev1;
            prev1 = nextWord;
        }

        // If retrograde wasn't connected, append it anyway if we have few words
        if (useRetrograde && retroEnding.length > 0 && words.length < minLength) {
            words.push(...retroEnding);
        }

        if (words.length >= 2) {
            candidates.push({
                words,
                score: qualityScore(words)
            });
        }
    }

    if (candidates.length === 0) return null;

    // Pick best quality
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0].words;

    // Format output
    let result = best.join(' ');
    result = result.charAt(0).toUpperCase() + result.slice(1);

    return result;
}

async function processMessageBatch(messages, state) {
    for (const [, msg] of messages) {
        if (msg.author.bot || !msg.content) continue;
        state.count++;

        const hash = hashText(msg.content);
        const result = await db.query(`
            INSERT INTO markov_messages (text, text_hash) 
            VALUES ($1, $2)
            ON CONFLICT (text_hash) DO NOTHING
            RETURNING id
        `, [msg.content, hash]);

        if (result.rows.length > 0) {
            addSample(msg.content);
            state.added++;
        }

        if (state.count >= KEEP_LAST) break;
    }
}

/**
 * Backfill from channel history
 */
async function backfill(channel) {
    try {
        console.log(`[Markov] Starting backfill from ${channel.name}`);
        let lastId = null;
        let state = { count: 0, added: 0 };

        while (state.count < KEEP_LAST) {
            const opts = { limit: 100 };
            if (lastId) opts.before = lastId;

            const messages = await channel.messages.fetch(opts);
            if (messages.size === 0) break;

            await processMessageBatch(messages, state);

            lastId = messages.last()?.id;
            await new Promise(r => setTimeout(r, 50));
        }

        console.log(`[Markov] Backfill: ${state.count} checked, ${state.added} added`);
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
