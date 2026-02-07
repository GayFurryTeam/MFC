/**
 * Markov Chain Service with bigram (n-gram) approach
 * Similar to markinim/Стицько bots for natural text generation
 */

const db = require('../db');

// Special tokens for sentence boundaries
const START_TOKEN = '__START__';
const END_TOKEN = '__END__';

// Maximum messages to keep in the training set
const MAX_MESSAGES = 1500;
const MAX_GENERATION_LENGTH = 50;
const MIN_GENERATION_LENGTH = 3;

let initialized = false;
let messageCount = 0;

/**
 * Initialize the service and create necessary tables
 */
async function init() {
    try {
        // Create markov_data table if not exists
        await db.query(`
            CREATE TABLE IF NOT EXISTS markov_data (
                id SERIAL PRIMARY KEY,
                key1 TEXT NOT NULL,
                key2 TEXT NOT NULL,
                next_word TEXT NOT NULL,
                frequency INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(key1, key2, next_word)
            )
        `);

        // Create index for faster lookups
        await db.query(`
            CREATE INDEX IF NOT EXISTS idx_markov_keys ON markov_data(key1, key2)
        `);

        // Create markov_messages table to track message count
        await db.query(`
            CREATE TABLE IF NOT EXISTS markov_messages (
                id SERIAL PRIMARY KEY,
                content_hash TEXT UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Get current message count
        const result = await db.query('SELECT COUNT(*) FROM markov_messages');
        messageCount = parseInt(result.rows[0].count, 10);

        initialized = true;
        console.log(`[Markov] Initialized with ${messageCount} messages`);
    } catch (error) {
        console.error('[Markov] Failed to initialize:', error);
    }
}

/**
 * Check if the markov database is empty
 */
async function isEmpty() {
    try {
        const result = await db.query('SELECT COUNT(*) FROM markov_data');
        return parseInt(result.rows[0].count, 10) === 0;
    } catch (error) {
        console.error('[Markov] isEmpty check failed:', error);
        return true;
    }
}

/**
 * Normalize text for processing
 * @param {string} text 
 * @returns {string}
 */
function normalizeText(text) {
    return text
        .toLowerCase()
        .replace(/https?:\/\/\S+/gi, '') // Remove URLs
        .replace(/<@!?\d+>/g, '')        // Remove Discord mentions
        .replace(/<#\d+>/g, '')          // Remove channel mentions
        .replace(/<@&\d+>/g, '')         // Remove role mentions
        .replace(/<a?:\w+:\d+>/g, '')    // Remove custom emojis
        .replace(/["""«»]/g, '"')        // Normalize quotes
        .replace(/['']/g, "'")           // Normalize apostrophes
        .replace(/\s+/g, ' ')            // Normalize whitespace
        .trim();
}

/**
 * Split text into sentences
 * @param {string} text 
 * @returns {string[]}
 */
function splitIntoSentences(text) {
    // Split on sentence-ending punctuation
    const sentences = text.split(/(?<=[.!?])\s+/);
    return sentences
        .map(s => s.trim())
        .filter(s => s.length > 0);
}

/**
 * Tokenize a sentence into words
 * @param {string} sentence 
 * @returns {string[]}
 */
function tokenize(sentence) {
    // Remove punctuation at the end, split by spaces
    const cleaned = sentence.replace(/[.!?,;:]+$/, '').trim();
    return cleaned.split(/\s+/).filter(w => w.length > 0);
}

/**
 * Generate a simple hash for message deduplication
 * @param {string} text 
 * @returns {string}
 */
function hashMessage(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
        const char = text.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return hash.toString(16);
}

/**
 * Train the model on new text
 * @param {string} text 
 */
async function train(text) {
    if (!initialized) {
        console.warn('[Markov] Not initialized, skipping training');
        return;
    }

    const normalized = normalizeText(text);
    if (normalized.length < 5) return; // Skip very short messages

    const contentHash = hashMessage(normalized);

    try {
        // Check if we've already trained on this message
        const existing = await db.query(
            'SELECT id FROM markov_messages WHERE content_hash = $1',
            [contentHash]
        );
        if (existing.rows.length > 0) return;

        // Store message hash
        await db.query(
            'INSERT INTO markov_messages (content_hash) VALUES ($1) ON CONFLICT DO NOTHING',
            [contentHash]
        );
        messageCount++;

        // If we have too many messages, prune old data
        if (messageCount > MAX_MESSAGES) {
            await pruneOldData();
        }

        // Split into sentences and train on each
        let sentences = splitIntoSentences(normalized);

        // If no clear sentences, treat the whole text as one
        if (sentences.length === 0 && normalized.length > 0) {
            sentences = [normalized];
        }

        // Collect all n-grams for batch insert
        const ngrams = [];

        for (const sentence of sentences) {
            const words = tokenize(sentence);
            if (words.length < 2) continue;

            // Add START tokens and END token
            const tokens = [START_TOKEN, START_TOKEN, ...words, END_TOKEN];

            // Create bigram -> next word mappings
            for (let i = 0; i < tokens.length - 2; i++) {
                ngrams.push({
                    key1: tokens[i],
                    key2: tokens[i + 1],
                    nextWord: tokens[i + 2]
                });
            }
        }

        if (ngrams.length === 0) return;

        // Batch insert using UNNEST for performance
        const key1Array = ngrams.map(n => n.key1);
        const key2Array = ngrams.map(n => n.key2);
        const nextWordArray = ngrams.map(n => n.nextWord);
        const freqArray = ngrams.map(() => 1); // Array of 1s

        await db.query(`
            INSERT INTO markov_data (key1, key2, next_word, frequency)
            SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::int[])
            ON CONFLICT (key1, key2, next_word)
            DO UPDATE SET frequency = markov_data.frequency + 1
        `, [key1Array, key2Array, nextWordArray, freqArray]);

    } catch (error) {
        console.error('[Markov] Training error:', error);
    }
}

/**
 * Remove old data to keep the database size manageable
 * Deletes oldest messages and their associated low-frequency n-grams
 */
async function pruneOldData() {
    try {
        // Delete oldest messages beyond MAX_MESSAGES
        const deleteCount = messageCount - MAX_MESSAGES;
        if (deleteCount <= 0) return;

        await db.query(`
            DELETE FROM markov_messages
            WHERE id IN (
                SELECT id FROM markov_messages
                ORDER BY created_at ASC
                LIMIT $1
            )
        `, [deleteCount]);

        // Delete low-frequency n-grams (frequency = 1) that are old
        // This helps clean up noise without destroying frequently-used patterns
        await db.query(`
            DELETE FROM markov_data
            WHERE frequency = 1 AND created_at < NOW() - INTERVAL '7 days'
        `);

        // Also limit total n-grams to prevent unbounded growth
        const countResult = await db.query('SELECT COUNT(*) FROM markov_data');
        const totalNgrams = parseInt(countResult.rows[0].count, 10);
        const maxNgrams = MAX_MESSAGES * 10; // ~10 n-grams per message average

        if (totalNgrams > maxNgrams) {
            const toDelete = totalNgrams - maxNgrams;
            await db.query(`
                DELETE FROM markov_data
                WHERE id IN (
                    SELECT id FROM markov_data
                    ORDER BY frequency ASC, created_at ASC
                    LIMIT $1
                )
            `, [toDelete]);
        }

        messageCount = MAX_MESSAGES;
        console.log(`[Markov] Pruned ${deleteCount} old messages`);
    } catch (error) {
        console.error('[Markov] Prune error:', error);
    }
}

/**
 * Generate text using the Markov chain
 * @param {Object} options - Optional generation options
 * @param {string} options.startWith - Optional starting text
 * @returns {Promise<string|null>}
 */
async function generate(options = {}) {
    if (!initialized) {
        console.warn('[Markov] Not initialized');
        return null;
    }

    try {
        const words = [];
        let key1 = START_TOKEN;
        let key2 = START_TOKEN;

        // If starting text provided, use it
        if (options.startWith) {
            const startTokens = tokenize(normalizeText(options.startWith));
            if (startTokens.length >= 2) {
                key1 = startTokens[startTokens.length - 2];
                key2 = startTokens[startTokens.length - 1];
                words.push(...startTokens);
            } else if (startTokens.length === 1) {
                // For single word, search for any key pair ending with this word
                key1 = START_TOKEN;
                key2 = startTokens[0];
                words.push(startTokens[0]);
            }
        }

        let attempts = 0;
        let resetCount = 0;
        const maxAttempts = MAX_GENERATION_LENGTH * 2;
        const maxResets = 5;

        while (words.length < MAX_GENERATION_LENGTH && attempts < maxAttempts) {
            attempts++;

            // Get possible next words with their frequencies
            const queryResult = await db.query(`
                SELECT next_word, frequency 
                FROM markov_data 
                WHERE key1 = $1 AND key2 = $2
            `, [key1, key2]);

            if (queryResult.rows.length === 0) {
                // Dead end - try to restart from a random point
                if (words.length >= MIN_GENERATION_LENGTH) {
                    break;
                }
                // Reset and try again (with limit to prevent infinite loops)
                resetCount++;
                if (resetCount >= maxResets) {
                    break;
                }
                key1 = START_TOKEN;
                key2 = START_TOKEN;
                words.length = 0;
                continue;
            }

            // Weighted random selection based on frequency
            const totalFreq = queryResult.rows.reduce((sum, row) => sum + row.frequency, 0);
            let random = Math.random() * totalFreq;
            let selectedWord = queryResult.rows[0].next_word;

            for (const row of queryResult.rows) {
                random -= row.frequency;
                if (random <= 0) {
                    selectedWord = row.next_word;
                    break;
                }
            }

            // Check for end token
            if (selectedWord === END_TOKEN) {
                if (words.length >= MIN_GENERATION_LENGTH) {
                    break;
                }
                // Too short, try to continue
                continue;
            }

            words.push(selectedWord);
            key1 = key2;
            key2 = selectedWord;
        }

        if (words.length < MIN_GENERATION_LENGTH) {
            return null;
        }

        // Capitalize first letter and add period if needed
        let generatedText = words.join(' ');
        generatedText = generatedText.charAt(0).toUpperCase() + generatedText.slice(1);

        if (!/[.!?]$/.test(generatedText)) {
            generatedText += '.';
        }

        return generatedText;
    } catch (error) {
        console.error('[Markov] Generation error:', error);
        return null;
    }
}

/**
 * Backfill training data from channel history
 * @param {TextChannel} channel 
 */
async function backfill(channel) {
    try {
        console.log(`[Markov] Starting backfill from channel ${channel.name}`);

        let lastMessageId = null;
        let totalMessages = 0;
        const batchSize = 100;

        while (totalMessages < MAX_MESSAGES) {
            const options = { limit: batchSize };
            if (lastMessageId) {
                options.before = lastMessageId;
            }

            const messages = await channel.messages.fetch(options);
            if (messages.size === 0) break;

            for (const [, message] of messages) {
                if (message.author.bot) continue;
                if (!message.content || message.content.length < 5) continue;

                await train(message.content);
                totalMessages++;

                if (totalMessages >= MAX_MESSAGES) break;
            }

            lastMessageId = messages.last()?.id;

            // Rate limiting
            await new Promise(resolve => setTimeout(resolve, 100));
        }

        console.log(`[Markov] Backfill complete: ${totalMessages} messages processed`);
    } catch (error) {
        console.error('[Markov] Backfill error:', error);
    }
}

/**
 * Get stats about the markov database
 * @returns {Promise<Object>}
 */
async function getStats() {
    try {
        const messageResult = await db.query('SELECT COUNT(*) FROM markov_messages');
        const dataResult = await db.query('SELECT COUNT(*) FROM markov_data');

        return {
            messages: parseInt(messageResult.rows[0].count, 10),
            ngrams: parseInt(dataResult.rows[0].count, 10)
        };
    } catch (error) {
        console.error('[Markov] Stats error:', error);
        return { messages: 0, ngrams: 0 };
    }
}

module.exports = {
    init,
    isEmpty,
    train,
    generate,
    backfill,
    getStats
};
