const redisClient = require('../config/redis');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class SessionService {
  constructor() {
    this.SESSION_PREFIX = 'session:';
    this.CONVERSATION_PREFIX = 'conversation:';
    this.USER_CONTEXT_PREFIX = 'user_context:';
    this.DEFAULT_TTL = 3600; // 1 hour
    this.CONVERSATION_TTL = 7200; // 2 hours
  }

  generateSessionId() {
    return uuidv4();
  }

  async createSession(callSid, phoneNumber, direction = 'inbound', metadata = {}) {
    const sessionId = this.generateSessionId();
    const sessionKey = `${this.SESSION_PREFIX}${sessionId}`;
    
    const sessionData = {
      sessionId,
      callSid,
      phoneNumber,
      direction,
      createdAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      status: 'active',
      turnCount: 0,
      metadata
    };

    try {
      await redisClient.setex(sessionKey, this.DEFAULT_TTL, JSON.stringify(sessionData));
      logger.info(`Session created: ${sessionId} for call: ${callSid}`);
      return sessionId;
    } catch (error) {
      logger.error('Failed to create session:', error);
      throw error;
    }
  }

  async getSession(sessionId) {
    const sessionKey = `${this.SESSION_PREFIX}${sessionId}`;
    
    try {
      const sessionData = await redisClient.get(sessionKey);
      if (!sessionData) {
        return null;
      }
      
      const session = JSON.parse(sessionData);
      await this.updateLastActivity(sessionId);
      return session;
    } catch (error) {
      logger.error(`Failed to get session ${sessionId}:`, error);
      return null;
    }
  }

  async updateSession(sessionId, updates) {
    const sessionKey = `${this.SESSION_PREFIX}${sessionId}`;
    
    try {
      const existingSession = await this.getSession(sessionId);
      if (!existingSession) {
        throw new Error(`Session ${sessionId} not found`);
      }

      const updatedSession = {
        ...existingSession,
        ...updates,
        lastActivity: new Date().toISOString()
      };

      await redisClient.setex(sessionKey, this.DEFAULT_TTL, JSON.stringify(updatedSession));
      return updatedSession;
    } catch (error) {
      logger.error(`Failed to update session ${sessionId}:`, error);
      throw error;
    }
  }

  async updateLastActivity(sessionId) {
    const sessionKey = `${this.SESSION_PREFIX}${sessionId}`;
    
    try {
      const sessionData = await redisClient.get(sessionKey);
      if (sessionData) {
        const session = JSON.parse(sessionData);
        session.lastActivity = new Date().toISOString();
        await redisClient.setex(sessionKey, this.DEFAULT_TTL, JSON.stringify(session));
      }
    } catch (error) {
      logger.error(`Failed to update last activity for session ${sessionId}:`, error);
    }
  }

  async endSession(sessionId) {
    const sessionKey = `${this.SESSION_PREFIX}${sessionId}`;
    
    try {
      await this.updateSession(sessionId, { 
        status: 'ended',
        endedAt: new Date().toISOString()
      });
      logger.info(`Session ended: ${sessionId}`);
    } catch (error) {
      logger.error(`Failed to end session ${sessionId}:`, error);
    }
  }

  async deleteSession(sessionId) {
    const sessionKey = `${this.SESSION_PREFIX}${sessionId}`;
    const conversationKey = `${this.CONVERSATION_PREFIX}${sessionId}`;
    
    try {
      await Promise.all([
        redisClient.del(sessionKey),
        redisClient.del(conversationKey)
      ]);
      logger.info(`Session deleted: ${sessionId}`);
    } catch (error) {
      logger.error(`Failed to delete session ${sessionId}:`, error);
    }
  }

  async setConversationContext(sessionId, context) {
    const contextKey = `${this.CONVERSATION_PREFIX}${sessionId}`;
    
    try {
      await redisClient.setex(contextKey, this.CONVERSATION_TTL, JSON.stringify(context));
    } catch (error) {
      logger.error(`Failed to set conversation context for ${sessionId}:`, error);
      throw error;
    }
  }

  async getConversationContext(sessionId) {
    const contextKey = `${this.CONVERSATION_PREFIX}${sessionId}`;
    
    try {
      const context = await redisClient.get(contextKey);
      return context ? JSON.parse(context) : {};
    } catch (error) {
      logger.error(`Failed to get conversation context for ${sessionId}:`, error);
      return {};
    }
  }

  async updateConversationContext(sessionId, updates) {
    try {
      const existingContext = await this.getConversationContext(sessionId);
      const updatedContext = {
        ...existingContext,
        ...updates,
        lastUpdated: new Date().toISOString()
      };
      
      await this.setConversationContext(sessionId, updatedContext);
      return updatedContext;
    } catch (error) {
      logger.error(`Failed to update conversation context for ${sessionId}:`, error);
      throw error;
    }
  }

  async setUserContext(phoneNumber, context, ttl = 86400) { // 24 hours default
    const contextKey = `${this.USER_CONTEXT_PREFIX}${phoneNumber}`;
    
    try {
      await redisClient.setex(contextKey, ttl, JSON.stringify(context));
    } catch (error) {
      logger.error(`Failed to set user context for ${phoneNumber}:`, error);
      throw error;
    }
  }

  async getUserContext(phoneNumber) {
    const contextKey = `${this.USER_CONTEXT_PREFIX}${phoneNumber}`;
    
    try {
      const context = await redisClient.get(contextKey);
      return context ? JSON.parse(context) : {};
    } catch (error) {
      logger.error(`Failed to get user context for ${phoneNumber}:`, error);
      return {};
    }
  }

  async cacheResponse(key, response, ttl = 300) { // 5 minutes default
    try {
      await redisClient.setex(`cache:${key}`, ttl, JSON.stringify(response));
    } catch (error) {
      logger.error(`Failed to cache response for ${key}:`, error);
    }
  }

  async getCachedResponse(key) {
    try {
      const response = await redisClient.get(`cache:${key}`);
      return response ? JSON.parse(response) : null;
    } catch (error) {
      logger.error(`Failed to get cached response for ${key}:`, error);
      return null;
    }
  }

  async getActiveSessions() {
    try {
      const keys = await redisClient.keys(`${this.SESSION_PREFIX}*`);
      const sessions = [];
      
      for (const key of keys) {
        const sessionData = await redisClient.get(key);
        if (sessionData) {
          const session = JSON.parse(sessionData);
          if (session.status === 'active') {
            sessions.push(session);
          }
        }
      }
      
      return sessions;
    } catch (error) {
      logger.error('Failed to get active sessions:', error);
      return [];
    }
  }
}

module.exports = new SessionService();