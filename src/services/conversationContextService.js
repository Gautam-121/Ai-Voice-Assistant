const redisClient = require('../config/redis');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class ConversationContextService {
  constructor() {
    this.CONTEXT_PREFIX = 'conversation_context:';
    this.MEMORY_PREFIX = 'conversation_memory:';
    this.INTENT_PREFIX = 'conversation_intent:';
    this.DEFAULT_TTL = 7200; // 2 hours
    this.MEMORY_TTL = 86400 * 7; // 1 week for long-term memory
    
    this.contextStats = {
      contextsCreated: 0,
      contextsRetrieved: 0,
      contextUpdates: 0,
      memoryStored: 0,
      intentDetections: 0
    };
  }

  async createConversationContext(sessionId, initialData = {}) {
    try {
      const contextId = uuidv4();
      const contextKey = `${this.CONTEXT_PREFIX}${sessionId}`;
      
      const context = {
        contextId,
        sessionId,
        createdAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString(),
        turnCount: 0,
        currentIntent: null,
        conversationState: 'active',
        
        // User information
        userInfo: {
          phoneNumber: initialData.phoneNumber,
          name: initialData.userName || null,
          preferredLanguage: initialData.language || 'en-US',
          timezone: initialData.timezone || 'UTC',
          isFirstTimeUser: initialData.isFirstTimeUser || false
        },

        // Conversation flow
        conversationFlow: {
          currentTopic: null,
          previousTopics: [],
          pendingActions: [],
          waitingForInput: false,
          lastUserIntent: null,
          conversationGoal: null
        },

        // Emotional and contextual state
        emotionalContext: {
          userEmotion: 'neutral',
          conversationTone: 'professional',
          urgencyLevel: 'normal',
          satisfactionLevel: null,
          frustrationIndicators: []
        },

        // Technical context
        technicalContext: {
          speechQuality: 'good',
          backgroundNoise: 'low',
          connectionQuality: 'good',
          averageConfidence: 0,
          transcriptionProvider: 'twilio'
        },

        // Conversation history (recent turns)
        conversationHistory: [],
        
        // Custom data
        customData: initialData.customData || {},
        
        // Metadata
        metadata: {
          callDirection: initialData.direction || 'inbound',
          initialGreeting: true,
          transferRequested: false,
          escalationLevel: 0,
          tags: []
        }
      };

      await redisClient.setex(contextKey, this.DEFAULT_TTL, JSON.stringify(context));
      this.contextStats.contextsCreated++;
      
      logger.info('Conversation context created', { 
        sessionId, 
        contextId,
        phoneNumber: context.userInfo.phoneNumber
      });

      return context;

    } catch (error) {
      logger.error('Error creating conversation context:', error);
      throw error;
    }
  }

  async getConversationContext(sessionId) {
    try {
      const contextKey = `${this.CONTEXT_PREFIX}${sessionId}`;
      const contextData = await redisClient.get(contextKey);
      
      if (!contextData) {
        logger.warn('Conversation context not found', { sessionId });
        return null;
      }

      const context = JSON.parse(contextData);
      this.contextStats.contextsRetrieved++;
      
      // Extend TTL since context is being actively used
      await redisClient.expire(contextKey, this.DEFAULT_TTL);
      
      return context;

    } catch (error) {
      logger.error('Error getting conversation context:', error);
      return null;
    }
  }

  async updateConversationContext(sessionId, updates) {
    try {
      const context = await this.getConversationContext(sessionId);
      if (!context) {
        throw new Error('Conversation context not found');
      }

      // Deep merge updates
      const updatedContext = this.deepMerge(context, {
        ...updates,
        lastUpdated: new Date().toISOString()
      });

      const contextKey = `${this.CONTEXT_PREFIX}${sessionId}`;
      await redisClient.setex(contextKey, this.DEFAULT_TTL, JSON.stringify(updatedContext));
      this.contextStats.contextUpdates++;

      logger.debug('Conversation context updated', { 
        sessionId, 
        updateKeys: Object.keys(updates)
      });

      return updatedContext;

    } catch (error) {
      logger.error('Error updating conversation context:', error);
      throw error;
    }
  }

  async addConversationTurn(sessionId, userInput, assistantResponse, metadata = {}) {
    try {
      const context = await this.getConversationContext(sessionId);
      if (!context) {
        throw new Error('Conversation context not found');
      }

      const turn = {
        turnNumber: context.turnCount + 1,
        timestamp: new Date().toISOString(),
        userMessage: userInput,
        assistantMessage: assistantResponse,
        userIntent: metadata.intent || null,
        confidence: metadata.confidence || 0,
        processingTime: metadata.processingTime || 0,
        emotionalCues: metadata.emotionalCues || {},
        metadata: metadata
      };

      // Add to conversation history (keep last 10 turns)
      const updatedHistory = [...(context.conversationHistory || []), turn].slice(-10);

      // Update context with new turn
      const updates = {
        turnCount: context.turnCount + 1,
        conversationHistory: updatedHistory,
        lastUpdated: new Date().toISOString()
      };

      // Update emotional context based on conversation
      if (metadata.userEmotion) {
        updates.emotionalContext = {
          ...context.emotionalContext,
          userEmotion: metadata.userEmotion
        };
      }

      // Update technical context
      if (metadata.speechQuality || metadata.confidence) {
        updates.technicalContext = {
          ...context.technicalContext,
          speechQuality: metadata.speechQuality || context.technicalContext.speechQuality,
          averageConfidence: this.calculateAverageConfidence(
            context.technicalContext.averageConfidence,
            metadata.confidence || 0,
            context.turnCount + 1
          )
        };
      }

      return await this.updateConversationContext(sessionId, updates);

    } catch (error) {
      logger.error('Error adding conversation turn:', error);
      throw error;
    }
  }

  async detectIntent(userInput, conversationContext) {
    try {
      const input = userInput.toLowerCase().trim();
      let detectedIntent = 'general';
      let confidence = 0.5;
      let entities = {};

      // Enhanced intent detection with context awareness
      const intentPatterns = {
        greeting: {
          patterns: ['hello', 'hi', 'hey', 'good morning', 'good afternoon', 'good evening'],
          confidence: 0.9
        },
        help: {
          patterns: ['help', 'assist', 'support', 'problem', 'issue', 'trouble'],
          confidence: 0.8
        },
        information: {
          patterns: ['what', 'how', 'when', 'where', 'why', 'tell me', 'explain', 'information'],
          confidence: 0.7
        },
        complaint: {
          patterns: ['complaint', 'complain', 'dissatisfied', 'unhappy', 'wrong', 'bad', 'terrible'],
          confidence: 0.8
        },
        appointment: {
          patterns: ['appointment', 'schedule', 'book', 'meeting', 'reservation'],
          confidence: 0.8
        },
        transfer: {
          patterns: ['transfer', 'human', 'agent', 'representative', 'person', 'someone else'],
          confidence: 0.9
        },
        goodbye: {
          patterns: ['goodbye', 'bye', 'thank you', 'thanks', 'that\'s all', 'done'],
          confidence: 0.9
        },
        urgent: {
          patterns: ['urgent', 'emergency', 'immediately', 'asap', 'critical', 'important'],
          confidence: 0.9
        }
      };

      // Pattern matching with context boosting
      for (const [intent, config] of Object.entries(intentPatterns)) {
        for (const pattern of config.patterns) {
          if (input.includes(pattern)) {
            if (confidence < config.confidence) {
              detectedIntent = intent;
              confidence = config.confidence;
            }
          }
        }
      }

      // Context-based intent refinement
      if (conversationContext) {
        // Boost confidence if intent matches conversation flow
        if (conversationContext.conversationFlow?.currentTopic === detectedIntent) {
          confidence = Math.min(confidence + 0.1, 1.0);
        }

        // Consider emotional context
        if (conversationContext.emotionalContext?.userEmotion === 'frustrated' && 
            ['complaint', 'transfer', 'help'].includes(detectedIntent)) {
          confidence = Math.min(confidence + 0.15, 1.0);
        }

        // First-time user context
        if (conversationContext.userInfo?.isFirstTimeUser && detectedIntent === 'greeting') {
          confidence = Math.min(confidence + 0.1, 1.0);
          entities.isFirstGreeting = true;
        }
      }

      // Entity extraction (basic)
      entities = {
        ...entities,
        ...this.extractBasicEntities(userInput)
      };

      const result = {
        intent: detectedIntent,
        confidence,
        entities,
        originalInput: userInput,
        timestamp: new Date().toISOString()
      };

      this.contextStats.intentDetections++;
      
      logger.debug('Intent detected', result);
      return result;

    } catch (error) {
      logger.error('Error detecting intent:', error);
      return {
        intent: 'general',
        confidence: 0.3,
        entities: {},
        error: error.message
      };
    }
  }

  extractBasicEntities(input) {
    const entities = {};

    // Phone numbers
    const phoneRegex = /(\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g;
    const phones = input.match(phoneRegex);
    if (phones) entities.phoneNumbers = phones;

    // Email addresses
    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
    const emails = input.match(emailRegex);
    if (emails) entities.emails = emails;

    // Names (basic detection after "my name is" or "I am")
    const nameRegex = /(?:my name is|I am|I'm|call me)\s+([A-Za-z]+(?:\s+[A-Za-z]+)?)/i;
    const nameMatch = input.match(nameRegex);
    if (nameMatch) entities.name = nameMatch[1];

    // Numbers
    const numberRegex = /\b\d+\b/g;
    const numbers = input.match(numberRegex);
    if (numbers) entities.numbers = numbers.map(n => parseInt(n));

    // Time expressions
    const timeRegex = /\b(?:\d{1,2}:\d{2}|\d{1,2}\s*(?:am|pm))\b/gi;
    const times = input.match(timeRegex);
    if (times) entities.times = times;

    // Dates (basic)
    const dateRegex = /\b(?:\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}-\d{1,2}-\d{2,4})\b/g;
    const dates = input.match(dateRegex);
    if (dates) entities.dates = dates;

    return entities;
  }

  async storeConversationMemory(sessionId, memoryData) {
    try {
      const memoryKey = `${this.MEMORY_PREFIX}${sessionId}`;
      const existingMemory = await redisClient.get(memoryKey);
      
      let memory = existingMemory ? JSON.parse(existingMemory) : {
        sessionId,
        createdAt: new Date().toISOString(),
        facts: [],
        preferences: {},
        history: []
      };

      // Add new memory data
      if (memoryData.facts) {
        memory.facts = [...memory.facts, ...memoryData.facts].slice(-20); // Keep last 20 facts
      }

      if (memoryData.preferences) {
        memory.preferences = { ...memory.preferences, ...memoryData.preferences };
      }

      if (memoryData.history) {
        memory.history = [...memory.history, ...memoryData.history].slice(-50); // Keep last 50 interactions
      }

      memory.lastUpdated = new Date().toISOString();

      await redisClient.setex(memoryKey, this.MEMORY_TTL, JSON.stringify(memory));
      this.contextStats.memoryStored++;

      logger.debug('Conversation memory stored', { sessionId, factsCount: memory.facts.length });
      return memory;

    } catch (error) {
      logger.error('Error storing conversation memory:', error);
      throw error;
    }
  }

  async getConversationMemory(sessionId) {
    try {
      const memoryKey = `${this.MEMORY_PREFIX}${sessionId}`;
      const memoryData = await redisClient.get(memoryKey);
      
      return memoryData ? JSON.parse(memoryData) : null;

    } catch (error) {
      logger.error('Error retrieving conversation memory:', error);
      return null;
    }
  }

  async analyzeConversationProgress(sessionId) {
    try {
      const context = await this.getConversationContext(sessionId);
      if (!context) {
        return { status: 'unknown', progress: 0 };
      }

      const analysis = {
        sessionId,
        status: context.conversationState,
        progress: this.calculateConversationProgress(context),
        turnCount: context.turnCount,
        duration: this.calculateDuration(context.createdAt),
        currentIntent: context.currentIntent,
        emotionalState: context.emotionalContext.userEmotion,
        satisfactionLevel: context.emotionalContext.satisfactionLevel,
        technicalQuality: {
          averageConfidence: context.technicalContext.averageConfidence,
          speechQuality: context.technicalContext.speechQuality
        },
        nextRecommendedAction: this.recommendNextAction(context),
        timestamp: new Date().toISOString()
      };

      return analysis;

    } catch (error) {
      logger.error('Error analyzing conversation progress:', error);
      return { status: 'error', error: error.message };
    }
  }

  calculateConversationProgress(context) {
    let progress = 0;

    // Base progress on turn count
    progress += Math.min(context.turnCount * 10, 40);

    // Progress based on intent resolution
    if (context.conversationFlow.conversationGoal) {
      progress += 20;
    }

    // Progress based on user satisfaction
    if (context.emotionalContext.satisfactionLevel === 'high') {
      progress += 30;
    } else if (context.emotionalContext.satisfactionLevel === 'medium') {
      progress += 15;
    }

    // Deduct for negative indicators
    if (context.emotionalContext.userEmotion === 'frustrated') {
      progress -= 10;
    }

    if (context.metadata.transferRequested) {
      progress -= 20;
    }

    return Math.max(0, Math.min(progress, 100));
  }

  calculateDuration(startTime) {
    const start = new Date(startTime);
    const now = new Date();
    return Math.floor((now - start) / 1000); // Duration in seconds
  }

  recommendNextAction(context) {
    // Simple rule-based recommendation system
    if (context.emotionalContext.userEmotion === 'frustrated') {
      return 'escalate_or_empathize';
    }

    if (context.turnCount > 10 && !context.conversationFlow.conversationGoal) {
      return 'clarify_goals';
    }

    if (context.metadata.transferRequested) {
      return 'initiate_transfer';
    }

    if (context.conversationFlow.pendingActions.length > 0) {
      return 'complete_pending_actions';
    }

    return 'continue_conversation';
  }

  calculateAverageConfidence(currentAverage, newConfidence, turnCount) {
    if (turnCount === 1) return newConfidence;
    return ((currentAverage * (turnCount - 1)) + newConfidence) / turnCount;
  }

  deepMerge(target, source) {
    const result = { ...target };
    
    for (const key in source) {
      if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        result[key] = this.deepMerge(result[key] || {}, source[key]);
      } else {
        result[key] = source[key];
      }
    }
    
    return result;
  }

  async deleteConversationContext(sessionId) {
    try {
      const contextKey = `${this.CONTEXT_PREFIX}${sessionId}`;
      const memoryKey = `${this.MEMORY_PREFIX}${sessionId}`;
      
      await Promise.all([
        redisClient.del(contextKey),
        redisClient.del(memoryKey)
      ]);

      logger.info('Conversation context deleted', { sessionId });

    } catch (error) {
      logger.error('Error deleting conversation context:', error);
    }
  }

  getContextStats() {
    return {
      ...this.contextStats,
      timestamp: new Date().toISOString()
    };
  }

  resetStats() {
    this.contextStats = {
      contextsCreated: 0,
      contextsRetrieved: 0,
      contextUpdates: 0,
      memoryStored: 0,
      intentDetections: 0
    };
    logger.info('Conversation context stats reset');
  }
}

module.exports = new ConversationContextService();