const NodeCache = require('node-cache');
const redisClient = require('../config/redis');
const logger = require('../utils/logger');
const crypto = require('crypto');

class ResponseCacheService {
  constructor() {
    // Multi-tier caching: Memory (fastest) + Redis (persistent)
    this.memoryCache = new NodeCache({
      stdTTL: 300, // 5 minutes for memory cache
      maxKeys: 500, // Limit memory usage
      checkperiod: 60 // Check for expired keys every minute
    });

    this.defaultTTL = {
      common_phrases: 3600, // 1 hour for common phrases
      dynamic_responses: 300, // 5 minutes for dynamic content
      user_specific: 1800, // 30 minutes for user-specific content
      emergency: 86400 // 24 hours for emergency/critical messages
    };

    this.commonPhrases = this.getCommonPhrases();
    this.cacheStats = {
      hits: 0,
      misses: 0,
      sets: 0,
      evictions: 0
    };

    this.initializeCommonPhrases();
  }

  getCommonPhrases() {
    return {
      // Greetings
      'greeting_hello': {
        text: 'Hello! I\'m your AI assistant. How can I help you today?',
        category: 'greeting',
        priority: 'high'
      },
      'greeting_welcome': {
        text: 'Welcome! I\'m here to assist you. What can I do for you?',
        category: 'greeting',
        priority: 'high'
      },
      'greeting_good_morning': {
        text: 'Good morning! How may I assist you today?',
        category: 'greeting',
        priority: 'high'
      },
      'greeting_good_afternoon': {
        text: 'Good afternoon! What can I help you with?',
        category: 'greeting',
        priority: 'high'
      },
      'greeting_good_evening': {
        text: 'Good evening! How can I be of service?',
        category: 'greeting',
        priority: 'high'
      },

      // Acknowledgments
      'ack_understood': {
        text: 'I understand. Let me help you with that.',
        category: 'acknowledgment',
        priority: 'high'
      },
      'ack_received': {
        text: 'Got it. I\'ll take care of that for you.',
        category: 'acknowledgment',
        priority: 'high'
      },
      'ack_processing': {
        text: 'I\'m processing your request. Please hold on for just a moment.',
        category: 'acknowledgment',
        priority: 'high'
      },

      // Apologies and errors
      'apology_general': {
        text: 'I apologize for any inconvenience. Let me help you resolve this.',
        category: 'apology',
        priority: 'high'
      },
      'apology_technical': {
        text: 'I\'m sorry, I\'m experiencing some technical difficulties. Please try again.',
        category: 'apology',
        priority: 'high'
      },
      'apology_unclear': {
        text: 'I\'m sorry, I didn\'t quite catch that. Could you please repeat what you said?',
        category: 'apology',
        priority: 'high'
      },
      'apology_no_answer': {
        text: 'I apologize, but I don\'t have an answer for that. Let me connect you with someone who can help.',
        category: 'apology',
        priority: 'high'
      },

      // Clarifications
      'clarify_repeat': {
        text: 'Could you please repeat that? I want to make sure I understand correctly.',
        category: 'clarification',
        priority: 'high'
      },
      'clarify_confirm': {
        text: 'Just to confirm, you\'re asking about...',
        category: 'clarification',
        priority: 'high'
      },
      'clarify_spell': {
        text: 'Could you please spell that for me?',
        category: 'clarification',
        priority: 'high'
      },

      // Hold and transfer
      'hold_short': {
        text: 'Please hold for just a moment while I look that up.',
        category: 'hold',
        priority: 'high'
      },
      'hold_long': {
        text: 'This may take a minute or two. Please stay on the line.',
        category: 'hold',
        priority: 'high'
      },
      'transfer_human': {
        text: 'I\'m going to connect you with a human agent who can better assist you. Please hold on.',
        category: 'transfer',
        priority: 'high'
      },

      // Closings
      'closing_thanks': {
        text: 'Thank you for calling. Is there anything else I can help you with?',
        category: 'closing',
        priority: 'high'
      },
      'closing_goodbye': {
        text: 'Thank you for your call. Have a wonderful day!',
        category: 'closing',
        priority: 'high'
      },
      'closing_callback': {
        text: 'We\'ll call you back shortly. Thank you for your patience.',
        category: 'closing',
        priority: 'high'
      },

      // System messages
      'system_recording': {
        text: 'Please note that this call may be recorded for quality assurance purposes.',
        category: 'system',
        priority: 'emergency'
      },
      'system_busy': {
        text: 'We\'re experiencing high call volume. Your call is important to us.',
        category: 'system',
        priority: 'high'
      }
    };
  }

  async initializeCommonPhrases() {
    try {
      for (const [key, phrase] of Object.entries(this.commonPhrases)) {
        await this.cacheResponse(
          key,
          phrase.text,
          {
            category: phrase.category,
            priority: phrase.priority,
            type: 'common_phrase',
            pregenerated: true
          },
          this.defaultTTL.common_phrases
        );
      }
      
      logger.info(`Initialized ${Object.keys(this.commonPhrases).length} common phrases in cache`);
    } catch (error) {
      logger.error('Error initializing common phrases:', error);
    }
  }

  generateCacheKey(text, options = {}) {
    const keyData = {
      text: text.trim().toLowerCase(),
      voiceProfile: options.voiceProfile || 'default',
      language: options.language || 'en-US',
      emotion: options.emotion || 'neutral',
      rate: options.rate || 'medium',
      pitch: options.pitch || 'medium'
    };

    const keyString = JSON.stringify(keyData);
    return crypto.createHash('md5').update(keyString).digest('hex');
  }

  async cacheResponse(key, text, metadata = {}, ttl = null) {
    try {
      const cacheKey = typeof key === 'string' ? key : this.generateCacheKey(key.text, key.options);
      const actualTTL = ttl || this.getTTLForCategory(metadata.category);
      
      const cacheData = {
        text,
        metadata: {
          ...metadata,
          cachedAt: new Date().toISOString(),
          ttl: actualTTL,
          hits: 0
        }
      };

      // Store in memory cache for fastest access
      this.memoryCache.set(cacheKey, cacheData);

      // Store in Redis for persistence
      await redisClient.setex(
        `response_cache:${cacheKey}`,
        actualTTL,
        JSON.stringify(cacheData)
      );

      this.cacheStats.sets++;
      
      logger.debug('Response cached', { 
        key: cacheKey.substring(0, 8), 
        textLength: text.length,
        ttl: actualTTL,
        category: metadata.category
      });

      return cacheKey;

    } catch (error) {
      logger.error('Error caching response:', error);
      return null;
    }
  }

  async getCachedResponse(key, options = {}) {
    try {
      const cacheKey = typeof key === 'string' ? key : this.generateCacheKey(key.text, key.options);

      // Try memory cache first
      let cacheData = this.memoryCache.get(cacheKey);
      
      if (cacheData) {
        // Update hit count
        cacheData.metadata.hits = (cacheData.metadata.hits || 0) + 1;
        cacheData.metadata.lastHit = new Date().toISOString();
        this.memoryCache.set(cacheKey, cacheData);
        
        this.cacheStats.hits++;
        
        logger.debug('Memory cache hit', { key: cacheKey.substring(0, 8) });
        return cacheData;
      }

      // Try Redis cache
      const redisData = await redisClient.get(`response_cache:${cacheKey}`);
      
      if (redisData) {
        cacheData = JSON.parse(redisData);
        
        // Update hit count
        cacheData.metadata.hits = (cacheData.metadata.hits || 0) + 1;
        cacheData.metadata.lastHit = new Date().toISOString();
        
        // Store back in memory for faster future access
        this.memoryCache.set(cacheKey, cacheData);
        
        // Update Redis with hit count
        await redisClient.setex(
          `response_cache:${cacheKey}`,
          await redisClient.ttl(`response_cache:${cacheKey}`),
          JSON.stringify(cacheData)
        );

        this.cacheStats.hits++;
        
        logger.debug('Redis cache hit', { key: cacheKey.substring(0, 8) });
        return cacheData;
      }

      this.cacheStats.misses++;
      return null;

    } catch (error) {
      logger.error('Error getting cached response:', error);
      this.cacheStats.misses++;
      return null;
    }
  }

  async cacheConversationResponse(text, conversationContext = {}, options = {}) {
    const metadata = {
      category: this.categorizeResponse(text, conversationContext),
      type: 'conversation_response',
      conversationId: conversationContext.conversationId,
      userIntent: conversationContext.intent,
      timestamp: new Date().toISOString()
    };

    const cacheKey = this.generateCacheKey(text, options);
    return await this.cacheResponse(cacheKey, text, metadata);
  }

  categorizeResponse(text, context = {}) {
    const textLower = text.toLowerCase();

    // Determine category based on content and context
    if (context.isGreeting || textLower.includes('hello') || textLower.includes('welcome')) {
      return 'greeting';
    }
    
    if (context.isClosing || textLower.includes('goodbye') || textLower.includes('thank you for calling')) {
      return 'closing';
    }
    
    if (textLower.includes('sorry') || textLower.includes('apologize')) {
      return 'apology';
    }
    
    if (textLower.includes('please hold') || textLower.includes('moment')) {
      return 'hold';
    }
    
    if (textLower.includes('transfer') || textLower.includes('connect you')) {
      return 'transfer';
    }
    
    if (context.isQuestion || textLower.includes('?')) {
      return 'question';
    }

    return 'general';
  }

  getTTLForCategory(category) {
    const categoryTTL = {
      greeting: this.defaultTTL.common_phrases,
      closing: this.defaultTTL.common_phrases,
      apology: this.defaultTTL.common_phrases,
      acknowledgment: this.defaultTTL.common_phrases,
      clarification: this.defaultTTL.common_phrases,
      hold: this.defaultTTL.common_phrases,
      transfer: this.defaultTTL.common_phrases,
      system: this.defaultTTL.emergency,
      question: this.defaultTTL.dynamic_responses,
      general: this.defaultTTL.dynamic_responses
    };

    return categoryTTL[category] || this.defaultTTL.dynamic_responses;
  }

  async getCommonPhrase(phraseKey, options = {}) {
    const phrase = this.commonPhrases[phraseKey];
    if (!phrase) {
      return null;
    }

    // Check if we have a cached processed version
    const cacheKey = this.generateCacheKey(phrase.text, options);
    const cached = await this.getCachedResponse(cacheKey, options);
    
    if (cached) {
      return {
        text: cached.text,
        cached: true,
        metadata: cached.metadata
      };
    }

    return {
      text: phrase.text,
      cached: false,
      category: phrase.category,
      priority: phrase.priority
    };
  }

  async preloadFrequentResponses(responses = []) {
    try {
      for (const response of responses) {
        const { text, options = {}, metadata = {} } = response;
        await this.cacheResponse(text, text, metadata);
      }
      
      logger.info(`Preloaded ${responses.length} frequent responses`);
    } catch (error) {
      logger.error('Error preloading frequent responses:', error);
    }
  }

  async warmupCache() {
    try {
      logger.info('Starting cache warmup...');

      // Pre-generate common greeting combinations
      const greetingVariations = [
        { emotion: 'friendly', rate: 'medium' },
        { emotion: 'professional', rate: 'medium' },
        { emotion: 'happy', rate: '105%' }
      ];

      for (const [key, phrase] of Object.entries(this.commonPhrases)) {
        if (phrase.priority === 'high') {
          for (const variation of greetingVariations) {
            const cacheKey = this.generateCacheKey(phrase.text, variation);
            await this.cacheResponse(cacheKey, phrase.text, {
              category: phrase.category,
              variation,
              warmedUp: true
            });
          }
        }
      }

      logger.info('Cache warmup completed');
    } catch (error) {
      logger.error('Error during cache warmup:', error);
    }
  }

  async invalidateCache(pattern = null) {
    try {
      if (pattern) {
        // Invalidate specific pattern
        const keys = this.memoryCache.keys();
        const matchingKeys = keys.filter(key => key.includes(pattern));
        
        for (const key of matchingKeys) {
          this.memoryCache.del(key);
          await redisClient.del(`response_cache:${key}`);
        }
        
        logger.info(`Invalidated ${matchingKeys.length} cache entries matching pattern: ${pattern}`);
      } else {
        // Clear all caches
        this.memoryCache.flushAll();
        
        const redisKeys = await redisClient.keys('response_cache:*');
        if (redisKeys.length > 0) {
          await redisClient.del(...redisKeys);
        }
        
        logger.info('All response caches cleared');
      }
    } catch (error) {
      logger.error('Error invalidating cache:', error);
    }
  }

  getCacheStats() {
    return {
      ...this.cacheStats,
      hitRate: this.cacheStats.hits > 0 
        ? (this.cacheStats.hits / (this.cacheStats.hits + this.cacheStats.misses)) * 100 
        : 0,
      memoryCache: {
        keys: this.memoryCache.keys().length,
        stats: this.memoryCache.getStats()
      },
      timestamp: new Date().toISOString()
    };
  }

  async getTopCachedResponses(limit = 10) {
    try {
      const keys = await redisClient.keys('response_cache:*');
      const responses = [];

      for (const key of keys.slice(0, limit * 2)) { // Get more than needed to sort
        const data = await redisClient.get(key);
        if (data) {
          const parsed = JSON.parse(data);
          responses.push({
            key: key.replace('response_cache:', ''),
            text: parsed.text.substring(0, 100), // Truncate for display
            hits: parsed.metadata.hits || 0,
            category: parsed.metadata.category,
            cachedAt: parsed.metadata.cachedAt
          });
        }
      }

      return responses
        .sort((a, b) => b.hits - a.hits)
        .slice(0, limit);

    } catch (error) {
      logger.error('Error getting top cached responses:', error);
      return [];
    }
  }

  resetStats() {
    this.cacheStats = {
      hits: 0,
      misses: 0,
      sets: 0,
      evictions: 0
    };
    logger.info('Cache stats reset');
  }
}

module.exports = new ResponseCacheService();