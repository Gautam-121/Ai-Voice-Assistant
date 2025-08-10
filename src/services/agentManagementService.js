const logger = require('../utils/logger');
const redisClient = require('../config/redis');

class AgentManagementService {
  constructor() {
    this.AGENT_PREFIX = 'agent:';
    this.AGENT_QUEUE_PREFIX = 'agent_queue:';
    this.AGENT_NOTIFICATION_PREFIX = 'agent_notification:';
    this.AGENT_TTL = 3600; // 1 hour

    // Mock agents for demonstration
    this.mockAgents = new Map([
      ['agent_001', {
        id: 'agent_001',
        name: 'Sarah Johnson',
        email: 'sarah.j@company.com',
        phoneNumber: '+1555001',
        status: 'available',
        skills: ['technical', 'billing', 'general'],
        languages: ['en-US', 'es-ES'],
        experienceLevel: 8, // 1-10 scale
        satisfactionRating: 4.7, // 1-5 scale
        activeCallCount: 0,
        maxConcurrentCalls: 3,
        canHandleHighPriority: true,
        department: 'technical_support',
        shift: {
          start: '09:00',
          end: '17:00',
          timezone: 'UTC'
        },
        previousCustomers: [],
        specializations: ['api_integration', 'troubleshooting']
      }],
      ['agent_002', {
        id: 'agent_002',
        name: 'Mike Chen',
        email: 'mike.c@company.com',
        phoneNumber: '+1555002',
        status: 'busy',
        skills: ['sales', 'billing', 'general'],
        languages: ['en-US'],
        experienceLevel: 6,
        satisfactionRating: 4.5,
        activeCallCount: 2,
        maxConcurrentCalls: 3,
        canHandleHighPriority: true,
        department: 'sales',
        shift: {
          start: '08:00',
          end: '16:00',
          timezone: 'UTC'
        },
        previousCustomers: [],
        specializations: ['product_demos', 'pricing']
      }],
      ['agent_003', {
        id: 'agent_003',
        name: 'Lisa Rodriguez',
        email: 'lisa.r@company.com',
        phoneNumber: '+1555003',
        status: 'available',
        skills: ['customer_service', 'complaints', 'general'],
        languages: ['en-US', 'es-ES'],
        experienceLevel: 9,
        satisfactionRating: 4.9,
        activeCallCount: 1,
        maxConcurrentCalls: 4,
        canHandleHighPriority: true,
        department: 'customer_service',
        shift: {
          start: '10:00',
          end: '18:00',
          timezone: 'UTC'
        },
        previousCustomers: [],
        specializations: ['complaint_resolution', 'escalations']
      }]
    ]);
  }

  async getAgent(agentId) {
    try {
      // Try Redis first
      const cachedAgent = await redisClient.get(`${this.AGENT_PREFIX}${agentId}`);
      if (cachedAgent) {
        return JSON.parse(cachedAgent);
      }

      // Fallback to mock data
      const mockAgent = this.mockAgents.get(agentId);
      if (mockAgent) {
        // Cache in Redis
        await redisClient.setex(`${this.AGENT_PREFIX}${agentId}`, this.AGENT_TTL, JSON.stringify(mockAgent));
        return mockAgent;
      }

      return null;

    } catch (error) {
      logger.error('Error getting agent:', error);
      return this.mockAgents.get(agentId) || null;
    }
  }

  async getAvailableAgents(criteria = {}) {
    try {
      const { skills = [], priority, urgency, department } = criteria;

      // Get all agents (in production, this would query a database)
      const allAgents = Array.from(this.mockAgents.values());

      // Filter available agents
      let availableAgents = allAgents.filter(agent => {
        // Must be available or have capacity
        if (agent.status === 'offline' || agent.status === 'unavailable') {
          return false;
        }
        
        if (agent.status === 'busy' && agent.activeCallCount >= agent.maxConcurrentCalls) {
          return false;
        }

        // Check if currently in their shift
        if (!this.isAgentInShift(agent)) {
          return false;
        }

        // Department filter
        if (department && agent.department !== department) {
          return false;
        }

        // Skill matching (at least one skill must match)
        if (skills.length > 0) {
          const hasRequiredSkill = skills.some(skill => agent.skills.includes(skill));
          if (!hasRequiredSkill) {
            return false;
          }
        }

        // Priority handling
        if (priority === 'high' && !agent.canHandleHighPriority) {
          return false;
        }

        return true;
      });

      // Sort by availability and suitability
      availableAgents.sort((a, b) => {
        // Prioritize truly available agents
        if (a.status === 'available' && b.status !== 'available') return -1;
        if (b.status === 'available' && a.status !== 'available') return 1;

        // Then by workload (lower is better)
        const workloadDiff = a.activeCallCount - b.activeCallCount;
        if (workloadDiff !== 0) return workloadDiff;

        // Then by satisfaction rating (higher is better)
        return b.satisfactionRating - a.satisfactionRating;
      });

      logger.debug('Found available agents', {
        total: allAgents.length,
        available: availableAgents.length,
        criteria
      });

      return availableAgents;

    } catch (error) {
      logger.error('Error getting available agents:', error);
      return [];
    }
  }

  async updateAgentStatus(agentId, status, metadata = {}) {
    try {
      const agent = await this.getAgent(agentId);
      if (!agent) {
        throw new Error('Agent not found');
      }

      const updatedAgent = {
        ...agent,
        status,
        lastStatusUpdate: new Date().toISOString(),
        ...metadata
      };

      // Update in cache
      await redisClient.setex(`${this.AGENT_PREFIX}${agentId}`, this.AGENT_TTL, JSON.stringify(updatedAgent));

      // Update mock data
      if (this.mockAgents.has(agentId)) {
        this.mockAgents.set(agentId, updatedAgent);
      }

      logger.info('Agent status updated', { agentId, status, metadata });
      return updatedAgent;

    } catch (error) {
      logger.error('Error updating agent status:', error);
      throw error;
    }
  }

  async incrementAgentCallCount(agentId) {
    try {
      const agent = await this.getAgent(agentId);
      if (!agent) {
        throw new Error('Agent not found');
      }

      return await this.updateAgentStatus(agentId, agent.status, {
        activeCallCount: agent.activeCallCount + 1
      });

    } catch (error) {
      logger.error('Error incrementing agent call count:', error);
      throw error;
    }
  }

  async decrementAgentCallCount(agentId) {
    try {
      const agent = await this.getAgent(agentId);
      if (!agent) {
        throw new Error('Agent not found');
      }

      const newCount = Math.max(0, agent.activeCallCount - 1);
      let newStatus = agent.status;

      // Update status based on call count
      if (newCount === 0 && agent.status === 'busy') {
        newStatus = 'available';
      }

      return await this.updateAgentStatus(agentId, newStatus, {
        activeCallCount: newCount
      });

    } catch (error) {
      logger.error('Error decrementing agent call count:', error);
      throw error;
    }
  }

  async notifyAgentOfIncomingTransfer(agentId, transferContext) {
    try {
      logger.info('Notifying agent of incoming transfer', { agentId });

      // Create notification
      const notification = {
        id: `notification_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        type: 'incoming_transfer',
        agentId,
        transferContext,
        createdAt: new Date().toISOString(),
        priority: transferContext.transfer?.urgency || 'medium',
        category: transferContext.transfer?.category || 'general'
      };

      // Store notification
      const notificationKey = `${this.AGENT_NOTIFICATION_PREFIX}${agentId}:${notification.id}`;
      await redisClient.setex(notificationKey, 300, JSON.stringify(notification)); // 5 minute TTL

      // In production, this would:
      // 1. Send push notification to agent's mobile app
      // 2. Update agent dashboard in real-time
      // 3. Send email/SMS if urgent
      // 4. Ring agent's phone if immediate response needed

      logger.info('Agent notification created', {
        agentId,
        notificationId: notification.id,
        priority: notification.priority
      });

      return notification;

    } catch (error) {
      logger.error('Error notifying agent:', error);
      throw error;
    }
  }

  async briefAgent(agentId, transferContext) {
    try {
      logger.info('Briefing agent for warm transfer', { agentId });

      // Create detailed briefing
      const briefing = {
        agentId,
        briefingTime: new Date().toISOString(),
        customerInfo: transferContext.customerInfo,
        conversationSummary: transferContext.conversation?.summary,
        urgency: transferContext.transfer?.urgency,
        category: transferContext.transfer?.category,
        keyPoints: this.extractKeyPoints(transferContext),
        recommendedApproach: this.generateRecommendedApproach(transferContext)
      };

      // Store briefing for agent access
      const briefingKey = `agent_briefing:${agentId}:${transferContext.sessionId}`;
      await redisClient.setex(briefingKey, 1800, JSON.stringify(briefing)); // 30 minutes

      // Send briefing to agent (in production, this would be real-time)
      await this.sendBriefingToAgent(agentId, briefing);

      logger.info('Agent briefed successfully', { agentId, sessionId: transferContext.sessionId });
      return briefing;

    } catch (error) {
      logger.error('Error briefing agent:', error);
      throw error;
    }
  }

  extractKeyPoints(transferContext) {
    const keyPoints = [];

    // Customer information
    if (transferContext.customerInfo?.name) {
      keyPoints.push(`Customer: ${transferContext.customerInfo.name}`);
    }

    // Transfer reason
    if (transferContext.transfer?.reason) {
      keyPoints.push(`Transfer Reason: ${transferContext.transfer.reason}`);
    }

    // Urgency
    if (transferContext.transfer?.urgency === 'high') {
      keyPoints.push('HIGH PRIORITY - Urgent issue requiring immediate attention');
    }

    // Previous issues
    if (transferContext.userHistory?.previousIssues?.length > 0) {
      keyPoints.push(`Previous Issues: ${transferContext.userHistory.previousIssues.length} recent issues`);
    }

    // AI attempts
    if (transferContext.aiAssessment?.attemptedSolutions?.length > 0) {
      keyPoints.push(`AI Attempted: ${transferContext.aiAssessment.attemptedSolutions.join(', ')}`);
    }

    // Customer emotion
    if (transferContext.conversation?.userEmotion && transferContext.conversation.userEmotion !== 'neutral') {
      keyPoints.push(`Customer Emotion: ${transferContext.conversation.userEmotion}`);
    }

    return keyPoints;
  }

  generateRecommendedApproach(transferContext) {
    let approach = [];

    // Based on emotion
    const emotion = transferContext.conversation?.userEmotion;
    if (['frustrated', 'angry'].includes(emotion)) {
      approach.push('Start with empathy and acknowledgment of frustration');
    } else if (emotion === 'confused') {
      approach.push('Use clear, simple language and confirm understanding frequently');
    }

    // Based on category
    const category = transferContext.transfer?.category;
    if (category === 'technical') {
      approach.push('Ask about technical environment and reproduce the issue');
    } else if (category === 'billing') {
      approach.push('Have billing system ready and verify account details');
    } else if (category === 'complaint') {
      approach.push('Focus on resolution and customer satisfaction');
    }

    // Based on urgency
    if (transferContext.transfer?.urgency === 'high') {
      approach.push('Prioritize immediate resolution and escalate if needed');
    }

    // Based on AI confidence
    const confidence = transferContext.aiAssessment?.confidenceLevel || 0;
    if (confidence < 0.5) {
      approach.push('Customer may have communication difficulties - be patient');
    }

    return approach.length > 0 ? approach : ['Provide standard professional service'];
  }

  async sendBriefingToAgent(agentId, briefing) {
    // In production, this would:
    // 1. Send to agent's dashboard/CRM system
    // 2. Display pop-up notification with key info
    // 3. Update agent's queue with priority information
    // 4. Send SMS/email summary if needed

    logger.debug('Briefing sent to agent', {
      agentId,
      keyPointsCount: briefing.keyPoints?.length || 0,
      urgency: briefing.urgency
    });

    // Simulate briefing delivery
    return Promise.resolve(true);
  }

  async getAgentNotifications(agentId) {
    try {
      const pattern = `${this.AGENT_NOTIFICATION_PREFIX}${agentId}:*`;
      const keys = await redisClient.keys(pattern);

      const notifications = [];
      for (const key of keys) {
        const data = await redisClient.get(key);
        if (data) {
          notifications.push(JSON.parse(data));
        }
      }

      return notifications.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    } catch (error) {
      logger.error('Error getting agent notifications:', error);
      return [];
    }
  }

  async markNotificationAsRead(agentId, notificationId) {
    try {
      const notificationKey = `${this.AGENT_NOTIFICATION_PREFIX}${agentId}:${notificationId}`;
      const notification = await redisClient.get(notificationKey);

      if (notification) {
        const updated = {
          ...JSON.parse(notification),
          readAt: new Date().toISOString()
        };
        await redisClient.setex(notificationKey, 300, JSON.stringify(updated));
      }

      return true;

    } catch (error) {
      logger.error('Error marking notification as read:', error);
      return false;
    }
  }

  isAgentInShift(agent) {
    try {
      if (!agent.shift) return true; // No shift restrictions

      const now = new Date();
      const currentTime = now.toLocaleTimeString('en-US', {
        timeZone: agent.shift.timezone || 'UTC',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit'
      });

      return currentTime >= agent.shift.start && currentTime <= agent.shift.end;

    } catch (error) {
      logger.error('Error checking agent shift:', error);
      return true; // Default to available if check fails
    }
  }

  async getAgentStats() {
    try {
      const allAgents = Array.from(this.mockAgents.values());
      
      const stats = {
        totalAgents: allAgents.length,
        availableAgents: allAgents.filter(a => a.status === 'available').length,
        busyAgents: allAgents.filter(a => a.status === 'busy').length,
        offlineAgents: allAgents.filter(a => a.status === 'offline').length,
        
        // Capacity metrics
        totalCapacity: allAgents.reduce((sum, a) => sum + a.maxConcurrentCalls, 0),
        currentLoad: allAgents.reduce((sum, a) => sum + a.activeCallCount, 0),
        
        // Quality metrics
        averageSatisfaction: allAgents.reduce((sum, a) => sum + a.satisfactionRating, 0) / allAgents.length,
        averageExperience: allAgents.reduce((sum, a) => sum + a.experienceLevel, 0) / allAgents.length,
        
        // Skill distribution
        skillCoverage: this.getSkillCoverage(allAgents),
        
        timestamp: new Date().toISOString()
      };

      return stats;

    } catch (error) {
      logger.error('Error getting agent stats:', error);
      return null;
    }
  }

  getSkillCoverage(agents) {
    const skillCounts = {};
    
    agents.forEach(agent => {
      agent.skills.forEach(skill => {
        skillCounts[skill] = (skillCounts[skill] || 0) + 1;
      });
    });

    return skillCounts;
  }

  // Mock method to simulate agent response time
  async simulateAgentResponse(agentId, responseTimeMs = 2000) {
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          agentId,
          response: 'ready',
          timestamp: new Date().toISOString()
        });
      }, responseTimeMs);
    });
  }
}

module.exports = new AgentManagementService();