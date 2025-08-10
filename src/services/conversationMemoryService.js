const redisClient = require('../config/redis');
const { User } = require('../models');
const logger = require('../utils/logger');

class ConversationMemoryService {
  constructor() {
    this.MEMORY_PREFIX = 'user_memory:';
    this.PREFERENCE_PREFIX = 'user_preferences:';
    this.INTERACTION_PREFIX = 'user_interactions:';
    this.MEMORY_TTL = 86400 * 30; // 30 days
    this.PREFERENCE_TTL = 86400 * 365; // 1 year
    
    this.memoryStats = {
      memoriesStored: 0,
      memoriesRetrieved: 0,
      preferencesUpdated: 0,
      interactionsLogged: 0
    };
  }

  async createUserMemory(phoneNumber, initialData = {}) {
    try {
      const memoryKey = `${this.MEMORY_PREFIX}${phoneNumber}`;
      
      const memory = {
        phoneNumber,
        createdAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString(),
        
        // Personal information learned during conversations
        personalInfo: {
          name: initialData.name || null,
          preferredName: initialData.preferredName || null,
          timezone: initialData.timezone || null,
          language: initialData.language || 'en-US',
          location: initialData.location || null
        },

        // Conversation patterns and preferences
        conversationPreferences: {
          communicationStyle: 'professional', // professional, casual, friendly
          responseLength: 'medium', // short, medium, detailed
          voiceProfile: initialData.voiceProfile || 'default',
          preferredGreeting: null,
          skipIntroductions: false
        },

        // Historical context and facts
        facts: [],
        
        // Previous issues and resolutions
        previousIssues: [],
        
        // Service preferences and history
        serviceHistory: {
          frequentRequests: [],
          resolvedIssues: [],
          escalations: [],
          satisfactionScores: []
        },

        // Behavioral patterns
        behaviorPatterns: {
          averageCallDuration: 0,
          commonIntents: {},
          timePreferences: {},
          emotionalPatterns: {}
        },

        // Custom metadata
        metadata: initialData.metadata || {}
      };

      await redisClient.setex(memoryKey, this.MEMORY_TTL, JSON.stringify(memory));
      this.memoryStats.memoriesStored++;

      logger.info('User memory created', { phoneNumber });
      return memory;

    } catch (error) {
      logger.error('Error creating user memory:', error);
      throw error;
    }
  }

  async getUserMemory(phoneNumber) {
    try {
      const memoryKey = `${this.MEMORY_PREFIX}${phoneNumber}`;
      const memoryData = await redisClient.get(memoryKey);
      
      if (memoryData) {
        this.memoryStats.memoriesRetrieved++;
        return JSON.parse(memoryData);
      }

      // Create new memory if none exists
      return await this.createUserMemory(phoneNumber);

    } catch (error) {
      logger.error('Error getting user memory:', error);
      return null;
    }
  }

  async updateUserMemory(phoneNumber, updates) {
    try {
      const memory = await this.getUserMemory(phoneNumber);
      if (!memory) {
        throw new Error('User memory not found');
      }

      // Deep merge updates
      const updatedMemory = this.deepMerge(memory, {
        ...updates,
        lastUpdated: new Date().toISOString()
      });

      const memoryKey = `${this.MEMORY_PREFIX}${phoneNumber}`;
      await redisClient.setex(memoryKey, this.MEMORY_TTL, JSON.stringify(updatedMemory));

      logger.debug('User memory updated', { phoneNumber, updateKeys: Object.keys(updates) });
      return updatedMemory;

    } catch (error) {
      logger.error('Error updating user memory:', error);
      throw error;
    }
  }

  async addFactToMemory(phoneNumber, fact, category = 'general', confidence = 1.0) {
    try {
      const memory = await this.getUserMemory(phoneNumber);
      
      const newFact = {
        id: `fact_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        text: fact,
        category,
        confidence,
        learnedAt: new Date().toISOString(),
        verifiedAt: null,
        timesReferenced: 0
      };

      // Add fact and limit to last 50 facts
      const updatedFacts = [...(memory.facts || []), newFact].slice(-50);

      await this.updateUserMemory(phoneNumber, {
        facts: updatedFacts
      });

      logger.info('Fact added to memory', { phoneNumber, category, fact: fact.substring(0, 50) });
      return newFact;

    } catch (error) {
      logger.error('Error adding fact to memory:', error);
      throw error;
    }
  }

  async addPreviousIssue(phoneNumber, issue) {
    try {
      const memory = await this.getUserMemory(phoneNumber);
      
      const issueRecord = {
        id: `issue_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        description: issue.description,
        category: issue.category || 'general',
        resolution: issue.resolution || null,
        status: issue.status || 'open',
        priority: issue.priority || 'medium',
        reportedAt: new Date().toISOString(),
        resolvedAt: issue.resolvedAt || null,
        satisfactionScore: issue.satisfactionScore || null,
        ticketId: issue.ticketId || null
      };

      // Add issue and limit to last 20 issues
      const updatedIssues = [...(memory.previousIssues || []), issueRecord].slice(-20);

      await this.updateUserMemory(phoneNumber, {
        previousIssues: updatedIssues
      });

      logger.info('Previous issue added to memory', { phoneNumber, category: issue.category });
      return issueRecord;

    } catch (error) {
      logger.error('Error adding previous issue:', error);
      throw error;
    }
  }

  async updateConversationPreferences(phoneNumber, preferences) {
    try {
      const updates = {
        conversationPreferences: preferences,
        'metadata.preferencesUpdatedAt': new Date().toISOString()
      };

      await this.updateUserMemory(phoneNumber, updates);
      this.memoryStats.preferencesUpdated++;

      logger.info('Conversation preferences updated', { phoneNumber, preferences });

    } catch (error) {
      logger.error('Error updating conversation preferences:', error);
      throw error;
    }
  }

  async recordInteraction(phoneNumber, interactionData) {
    try {
      const interactionId = `int_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const interactionKey = `${this.INTERACTION_PREFIX}${phoneNumber}:${interactionId}`;
      
      const interaction = {
        id: interactionId,
        phoneNumber,
        sessionId: interactionData.sessionId,
        timestamp: new Date().toISOString(),
        
        // Call details
        duration: interactionData.duration || 0,
        turnCount: interactionData.turnCount || 0,
        intent: interactionData.intent || 'general',
        outcome: interactionData.outcome || 'completed',
        
        // Quality metrics
        averageConfidence: interactionData.averageConfidence || 0,
        speechQuality: interactionData.speechQuality || 'good',
        userSatisfaction: interactionData.userSatisfaction || null,
        
        // Emotional context
        userEmotion: interactionData.userEmotion || 'neutral',
        emotionalJourney: interactionData.emotionalJourney || [],
        
        // Technical metrics
        transferRequired: interactionData.transferRequired || false,
        escalationLevel: interactionData.escalationLevel || 0,
        issuesResolved: interactionData.issuesResolved || 0,
        
        // Additional data
        topics: interactionData.topics || [],
        functionsUsed: interactionData.functionsUsed || [],
        metadata: interactionData.metadata || {}
      };

      // Store interaction
      await redisClient.setex(interactionKey, this.MEMORY_TTL, JSON.stringify(interaction));
      
      // Update behavioral patterns in user memory
      await this.updateBehavioralPatterns(phoneNumber, interaction);
      
      this.memoryStats.interactionsLogged++;
      
      logger.info('Interaction recorded', { 
        phoneNumber, 
        interactionId, 
        duration: interaction.duration,
        outcome: interaction.outcome
      });

      return interaction;

    } catch (error) {
      logger.error('Error recording interaction:', error);
      throw error;
    }
  }

  async updateBehavioralPatterns(phoneNumber, interaction) {
    try {
      const memory = await this.getUserMemory(phoneNumber);
      const patterns = memory.behaviorPatterns || {};

      // Update average call duration
      const currentAvg = patterns.averageCallDuration || 0;
      const totalInteractions = await this.getInteractionCount(phoneNumber);
      const newAvgDuration = totalInteractions > 0 
        ? ((currentAvg * (totalInteractions - 1)) + interaction.duration) / totalInteractions
        : interaction.duration;

      // Update common intents
      const commonIntents = patterns.commonIntents || {};
      commonIntents[interaction.intent] = (commonIntents[interaction.intent] || 0) + 1;

      // Update time preferences
      const hour = new Date(interaction.timestamp).getHours();
      const timeSlot = this.getTimeSlot(hour);
      const timePreferences = patterns.timePreferences || {};
      timePreferences[timeSlot] = (timePreferences[timeSlot] || 0) + 1;

      // Update emotional patterns
      const emotionalPatterns = patterns.emotionalPatterns || {};
      emotionalPatterns[interaction.userEmotion] = (emotionalPatterns[interaction.userEmotion] || 0) + 1;

      await this.updateUserMemory(phoneNumber, {
        behaviorPatterns: {
          averageCallDuration: newAvgDuration,
          commonIntents,
          timePreferences,
          emotionalPatterns,
          lastPatternUpdate: new Date().toISOString()
        }
      });

    } catch (error) {
      logger.error('Error updating behavioral patterns:', error);
    }
  }

  async getInteractionHistory(phoneNumber, limit = 10) {
    try {
      const pattern = `${this.INTERACTION_PREFIX}${phoneNumber}:*`;
      const keys = await redisClient.keys(pattern);
      
      const interactions = [];
      for (const key of keys.slice(-limit)) {
        const data = await redisClient.get(key);
        if (data) {
          interactions.push(JSON.parse(data));
        }
      }

      return interactions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    } catch (error) {
      logger.error('Error getting interaction history:', error);
      return [];
    }
  }

  async getInteractionCount(phoneNumber) {
    try {
      const pattern = `${this.INTERACTION_PREFIX}${phoneNumber}:*`;
      const keys = await redisClient.keys(pattern);
      return keys.length;
    } catch (error) {
      logger.error('Error getting interaction count:', error);
      return 0;
    }
  }

  async analyzeUserPatterns(phoneNumber) {
    try {
      const memory = await this.getUserMemory(phoneNumber);
      const interactions = await this.getInteractionHistory(phoneNumber, 50);
      
      if (!memory || interactions.length === 0) {
        return {
          phoneNumber,
          analysis: 'insufficient_data',
          recommendations: ['Gather more interaction data for meaningful analysis']
        };
      }

      const analysis = {
        phoneNumber,
        analysisDate: new Date().toISOString(),
        
        // Communication patterns
        communicationStyle: this.analyzeCommunicationStyle(interactions),
        preferredContactTimes: this.analyzeContactTimes(memory.behaviorPatterns?.timePreferences),
        averageCallDuration: memory.behaviorPatterns?.averageCallDuration || 0,
        
        // Issue patterns
        commonIssueTypes: this.analyzeCommonIssues(memory.previousIssues || []),
        resolutionPatterns: this.analyzeResolutionPatterns(interactions),
        
        // Satisfaction patterns
        satisfactionTrend: this.analyzeSatisfactionTrend(interactions),
        emotionalPatterns: memory.behaviorPatterns?.emotionalPatterns || {},
        
        // Recommendations
        recommendations: this.generateRecommendations(memory, interactions)
      };

      return analysis;

    } catch (error) {
      logger.error('Error analyzing user patterns:', error);
      return { phoneNumber, analysis: 'error', error: error.message };
    }
  }

  analyzeCommunicationStyle(interactions) {
    const styles = { professional: 0, casual: 0, urgent: 0 };
    
    interactions.forEach(interaction => {
      if (interaction.emotionalJourney && interaction.emotionalJourney.includes('frustrated')) {
        styles.urgent++;
      } else if (interaction.turnCount > 5) {
        styles.casual++;
      } else {
        styles.professional++;
      }
    });

    return Object.keys(styles).reduce((a, b) => styles[a] > styles[b] ? a : b);
  }

  analyzeContactTimes(timePreferences = {}) {
    const sortedTimes = Object.entries(timePreferences)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 3);
    
    return sortedTimes.map(([timeSlot, count]) => ({ timeSlot, frequency: count }));
  }

  analyzeCommonIssues(previousIssues) {
    const categories = {};
    previousIssues.forEach(issue => {
      categories[issue.category] = (categories[issue.category] || 0) + 1;
    });
    
    return Object.entries(categories)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 5)
      .map(([category, count]) => ({ category, count }));
  }

  analyzeResolutionPatterns(interactions) {
    const outcomes = {};
    let totalResolved = 0;
    
    interactions.forEach(interaction => {
      outcomes[interaction.outcome] = (outcomes[interaction.outcome] || 0) + 1;
      if (interaction.outcome === 'resolved') totalResolved++;
    });

    return {
      outcomes,
      resolutionRate: interactions.length > 0 ? (totalResolved / interactions.length) * 100 : 0
    };
  }

  analyzeSatisfactionTrend(interactions) {
    const scores = interactions
      .filter(i => i.userSatisfaction)
      .map(i => ({ timestamp: i.timestamp, score: i.userSatisfaction }))
      .slice(-20); // Last 20 interactions with satisfaction scores

    if (scores.length === 0) return { trend: 'unknown', averageScore: null };

    const averageScore = scores.reduce((sum, s) => sum + s.score, 0) / scores.length;
    
    // Simple trend analysis
    const recentScores = scores.slice(-5);
    const earlierScores = scores.slice(0, -5);
    
    let trend = 'stable';
    if (recentScores.length > 0 && earlierScores.length > 0) {
      const recentAvg = recentScores.reduce((sum, s) => sum + s.score, 0) / recentScores.length;
      const earlierAvg = earlierScores.reduce((sum, s) => sum + s.score, 0) / earlierScores.length;
      
      if (recentAvg > earlierAvg + 0.5) trend = 'improving';
      else if (recentAvg < earlierAvg - 0.5) trend = 'declining';
    }

    return { trend, averageScore, dataPoints: scores.length };
  }

  generateRecommendations(memory, interactions) {
    const recommendations = [];

    // Communication style recommendations
    const avgDuration = memory.behaviorPatterns?.averageCallDuration || 0;
    if (avgDuration > 600) { // 10 minutes
      recommendations.push('Consider proactive information gathering to reduce call duration');
    }

    // Issue pattern recommendations
    const commonIntents = memory.behaviorPatterns?.commonIntents || {};
    const mostCommonIntent = Object.keys(commonIntents).reduce((a, b) => 
      commonIntents[a] > commonIntents[b] ? a : b, 'general');
    
    if (mostCommonIntent === 'complaint') {
      recommendations.push('User frequently calls with complaints - consider proactive outreach');
    }

    // Satisfaction recommendations
    const recentInteractions = interactions.slice(0, 5);
    const hasRecentEscalations = recentInteractions.some(i => i.escalationLevel > 0);
    
    if (hasRecentEscalations) {
      recommendations.push('Recent escalations detected - provide priority handling');
    }

    // Personalization recommendations
    if (memory.personalInfo?.name) {
      recommendations.push('Use personal name for warmer greetings');
    }

    return recommendations;
  }

  getTimeSlot(hour) {
    if (hour >= 6 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 17) return 'afternoon';
    if (hour >= 17 && hour < 21) return 'evening';
    return 'night';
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

  async cleanup(olderThanDays = 30) {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - olderThanDays);
      
      // Clean up old interactions
      const interactionPattern = `${this.INTERACTION_PREFIX}*`;
      const keys = await redisClient.keys(interactionPattern);
      
      let deletedCount = 0;
      for (const key of keys) {
        const data = await redisClient.get(key);
        if (data) {
          const interaction = JSON.parse(data);
          if (new Date(interaction.timestamp) < cutoffDate) {
            await redisClient.del(key);
            deletedCount++;
          }
        }
      }

      if (deletedCount > 0) {
        logger.info(`Cleaned up ${deletedCount} old interactions`);
      }

    } catch (error) {
      logger.error('Error cleaning up old memory data:', error);
    }
  }

  getMemoryStats() {
    return {
      ...this.memoryStats,
      timestamp: new Date().toISOString()
    };
  }

  resetStats() {
    this.memoryStats = {
      memoriesStored: 0,
      memoriesRetrieved: 0,
      preferencesUpdated: 0,
      interactionsLogged: 0
    };
    logger.info('Conversation memory stats reset');
  }
}

module.exports = new ConversationMemoryService();