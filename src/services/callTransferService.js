const twilio = require('twilio');
const logger = require('../utils/logger');
const sessionService = require('./sessionService');
const conversationContextService = require('./conversationContextService');
const conversationMemoryService = require('./conversationMemoryService');
const agentManagementService = require('./agentManagementService');

class CallTransferService {
  constructor() {
    this.twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    this.activeTransfers = new Map();
    this.transferStats = {
      totalTransfers: 0,
      successfulTransfers: 0,
      failedTransfers: 0,
      averageTransferTime: 0,
      averageWaitTime: 0
    };

    // Transfer types
    this.transferTypes = {
      WARM: 'warm',        // Agent briefed before customer joins
      COLD: 'cold',        // Direct transfer with context
      CONFERENCE: 'conference'  // Three-way call
    };
  }

  async initiateTransfer(sessionId, transferRequest) {
    try {
      const {
        transferType = this.transferTypes.COLD,
        reason,
        priority = 'medium',
        skillsRequired = [],
        agentId = null,
        urgency = 'normal'
      } = transferRequest;

      logger.info('Initiating call transfer', {
        sessionId,
        transferType,
        reason,
        priority,
        skillsRequired,
        agentId
      });

      // Get session and conversation context
      const session = await sessionService.getSession(sessionId);
      if (!session) {
        throw new Error('Session not found');
      }

      const conversationContext = await conversationContextService.getConversationContext(sessionId);
      if (!conversationContext) {
        throw new Error('Conversation context not found');
      }

      // Find appropriate agent
      const selectedAgent = await this.findBestAgent({
        skillsRequired,
        preferredAgentId: agentId,
        priority,
        urgency,
        customerContext: conversationContext
      });

      if (!selectedAgent) {
        throw new Error('No available agents found matching criteria');
      }

      // Prepare transfer context
      const transferContext = await this.prepareTransferContext(sessionId, conversationContext, reason);

      // Create transfer record
      const transferRecord = {
        id: `transfer_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        sessionId,
        fromSystem: 'ai_assistant',
        toAgent: selectedAgent.id,
        transferType,
        reason,
        priority,
        status: 'initiating',
        context: transferContext,
        createdAt: new Date().toISOString(),
        callSid: session.callSid
      };

      this.activeTransfers.set(transferRecord.id, transferRecord);

      // Execute transfer based on type
      let transferResult;
      switch (transferType) {
        case this.transferTypes.WARM:
          transferResult = await this.executeWarmTransfer(transferRecord, selectedAgent);
          break;
        case this.transferTypes.CONFERENCE:
          transferResult = await this.executeConferenceTransfer(transferRecord, selectedAgent);
          break;
        case this.transferTypes.COLD:
        default:
          transferResult = await this.executeColdTransfer(transferRecord, selectedAgent);
          break;
      }

      // Update statistics
      this.transferStats.totalTransfers++;
      if (transferResult.success) {
        this.transferStats.successfulTransfers++;
      } else {
        this.transferStats.failedTransfers++;
      }

      logger.info('Transfer initiated', {
        transferId: transferRecord.id,
        success: transferResult.success,
        transferType,
        agentId: selectedAgent.id
      });

      return {
        success: transferResult.success,
        transferId: transferRecord.id,
        agent: selectedAgent,
        estimatedWaitTime: transferResult.estimatedWaitTime,
        message: transferResult.message
      };

    } catch (error) {
      logger.error('Error initiating transfer:', error);
      this.transferStats.failedTransfers++;
      throw error;
    }
  }

  async findBestAgent(criteria) {
    try {
      const {
        skillsRequired = [],
        preferredAgentId,
        priority,
        urgency,
        customerContext
      } = criteria;

      // If specific agent requested, check availability
      if (preferredAgentId) {
        const preferredAgent = await agentManagementService.getAgent(preferredAgentId);
        if (preferredAgent && preferredAgent.status === 'available') {
          return preferredAgent;
        }
      }

      // Get available agents
      const availableAgents = await agentManagementService.getAvailableAgents({
        skills: skillsRequired,
        priority,
        urgency
      });

      if (availableAgents.length === 0) {
        return null;
      }

      // Score agents based on criteria
      const scoredAgents = availableAgents.map(agent => ({
        ...agent,
        score: this.calculateAgentScore(agent, criteria, customerContext)
      }));

      // Sort by score (highest first)
      scoredAgents.sort((a, b) => b.score - a.score);

      return scoredAgents[0];

    } catch (error) {
      logger.error('Error finding best agent:', error);
      return null;
    }
  }

  calculateAgentScore(agent, criteria, customerContext) {
    let score = 0;

    // Skill matching
    const matchedSkills = criteria.skillsRequired.filter(skill => 
      agent.skills.includes(skill)
    );
    score += (matchedSkills.length / Math.max(1, criteria.skillsRequired.length)) * 40;

    // Language matching
    if (customerContext.language && agent.languages.includes(customerContext.language)) {
      score += 20;
    }

    // Experience level
    score += Math.min(agent.experienceLevel * 2, 20);

    // Current workload (lower is better)
    score += Math.max(0, 20 - (agent.activeCallCount * 5));

    // Customer satisfaction rating
    score += (agent.satisfactionRating / 5) * 20;

    // Priority handling capability
    if (criteria.priority === 'high' && agent.canHandleHighPriority) {
      score += 10;
    }

    // Previous interaction history
    if (customerContext.phoneNumber && agent.previousCustomers?.includes(customerContext.phoneNumber)) {
      score += 15; // Bonus for familiarity
    }

    return Math.round(score);
  }

  async prepareTransferContext(sessionId, conversationContext, reason) {
    try {
      // Get conversation history summary
      const conversationSummary = await this.generateConversationSummary(conversationContext);
      
      // Get user memory for additional context
      const userMemory = conversationContext.phoneNumber
        ? await conversationMemoryService.getUserMemory(conversationContext.phoneNumber)
        : null;

      // Prepare context package
      const transferContext = {
        // Basic information
        sessionId,
        customerInfo: {
          phoneNumber: conversationContext.phoneNumber,
          name: conversationContext.personalInfo?.name,
          preferredName: conversationContext.personalInfo?.preferredName,
          language: conversationContext.language || 'en-US',
          timezone: conversationContext.timezone
        },

        // Call information
        callInfo: {
          direction: conversationContext.direction,
          startTime: conversationContext.startTime,
          duration: conversationContext.duration,
          callType: conversationContext.callType || 'support'
        },

        // Conversation context
        conversation: {
          summary: conversationSummary,
          currentIntent: conversationContext.currentIntent,
          userEmotion: conversationContext.emotionalContext?.userEmotion || 'neutral',
          topics: conversationContext.topics || [],
          turnCount: conversationContext.conversationHistory?.length || 0
        },

        // Transfer details
        transfer: {
          reason,
          requestedAt: new Date().toISOString(),
          urgency: this.assessUrgency(conversationContext),
          category: this.categorizeTransfer(reason, conversationContext)
        },

        // User history
        userHistory: userMemory ? {
          totalCalls: userMemory.serviceHistory?.totalCalls || 0,
          previousIssues: userMemory.previousIssues?.slice(-3) || [],
          satisfactionHistory: userMemory.serviceHistory?.satisfactionScores?.slice(-5) || [],
          notes: userMemory.facts?.slice(-5) || []
        } : null,

        // AI assessment
        aiAssessment: {
          confidenceLevel: this.calculateConfidenceLevel(conversationContext),
          resolvedIssues: conversationContext.resolvedIssues || [],
          attemptedSolutions: conversationContext.attemptedSolutions || [],
          functionsUsed: conversationContext.functionsUsed || []
        }
      };

      logger.debug('Transfer context prepared', {
        sessionId,
        contextSize: JSON.stringify(transferContext).length,
        hasSummary: !!conversationSummary,
        hasUserHistory: !!userMemory
      });

      return transferContext;

    } catch (error) {
      logger.error('Error preparing transfer context:', error);
      return {
        sessionId,
        error: 'Context preparation failed',
        basicInfo: {
          phoneNumber: conversationContext.phoneNumber,
          reason
        }
      };
    }
  }

  async generateConversationSummary(conversationContext) {
    try {
      const history = conversationContext.conversationHistory || [];
      
      if (history.length === 0) {
        return 'No conversation history available.';
      }

      // Get recent conversation turns (last 5-10 turns)
      const recentTurns = history.slice(-8);
      
      let summary = 'Conversation Summary:\n';
      
      // Add initial issue/request
      if (recentTurns.length > 0) {
        summary += `Initial Request: ${recentTurns[0].userMessage}\n\n`;
      }

      // Add key points from conversation
      const keyPoints = [];
      recentTurns.forEach((turn, index) => {
        if (turn.intent && turn.intent !== 'general') {
          keyPoints.push(`- ${turn.intent}: ${turn.userMessage.substring(0, 100)}...`);
        }
      });

      if (keyPoints.length > 0) {
        summary += 'Key Discussion Points:\n' + keyPoints.join('\n') + '\n\n';
      }

      // Add current status
      const lastTurn = recentTurns[recentTurns.length - 1];
      if (lastTurn) {
        summary += `Current Status: ${lastTurn.assistantMessage}\n`;
        summary += `User's Last Response: ${lastTurn.userMessage}`;
      }

      return summary;

    } catch (error) {
      logger.error('Error generating conversation summary:', error);
      return 'Unable to generate conversation summary.';
    }
  }

  async executeColdTransfer(transferRecord, agent) {
    try {
      logger.info('Executing cold transfer', {
        transferId: transferRecord.id,
        agentId: agent.id
      });

      // Send context to agent system
      await agentManagementService.notifyAgentOfIncomingTransfer(agent.id, transferRecord.context);

      // Create TwiML for transfer
      const transferUrl = await this.createTransferUrl(transferRecord, agent);

      // Update transfer status
      transferRecord.status = 'transferring';
      transferRecord.transferredAt = new Date().toISOString();

      logger.info('Cold transfer executed', {
        transferId: transferRecord.id,
        transferUrl
      });

      return {
        success: true,
        transferUrl,
        estimatedWaitTime: this.estimateWaitTime(agent),
        message: `Transferring you to ${agent.name}. Please hold while we connect you.`
      };

    } catch (error) {
      logger.error('Error executing cold transfer:', error);
      transferRecord.status = 'failed';
      transferRecord.errorMessage = error.message;

      return {
        success: false,
        message: 'Transfer failed. Please try again or wait for the next available agent.'
      };
    }
  }

  async executeWarmTransfer(transferRecord, agent) {
    try {
      logger.info('Executing warm transfer', {
        transferId: transferRecord.id,
        agentId: agent.id
      });

      // Step 1: Brief the agent
      await agentManagementService.briefAgent(agent.id, transferRecord.context);

      // Step 2: Wait for agent confirmation (in real system, this would be async)
      await this.waitForAgentReady(agent.id, 30000); // 30 second timeout

      // Step 3: Connect customer to agent
      const transferUrl = await this.createTransferUrl(transferRecord, agent);

      transferRecord.status = 'transferring';
      transferRecord.transferredAt = new Date().toISOString();

      return {
        success: true,
        transferUrl,
        estimatedWaitTime: 5000, // Minimal wait for warm transfer
        message: `I've briefed ${agent.name} about your situation. Connecting you now.`
      };

    } catch (error) {
      logger.error('Error executing warm transfer:', error);
      
      // Fallback to cold transfer
      logger.info('Falling back to cold transfer');
      return await this.executeColdTransfer(transferRecord, agent);
    }
  }

  async executeConferenceTransfer(transferRecord, agent) {
    try {
      logger.info('Executing conference transfer', {
        transferId: transferRecord.id,
        agentId: agent.id
      });

      // Create conference room
      const conferenceName = `transfer_${transferRecord.id}`;
      
      // Add agent to conference first
      await this.addAgentToConference(conferenceName, agent);

      // Brief agent while customer is still with AI
      await agentManagementService.briefAgent(agent.id, transferRecord.context);

      // Create conference URL for customer
      const conferenceUrl = await this.createConferenceUrl(conferenceName, transferRecord);

      transferRecord.status = 'conferencing';
      transferRecord.conferenceRoom = conferenceName;
      transferRecord.transferredAt = new Date().toISOString();

      return {
        success: true,
        transferUrl: conferenceUrl,
        estimatedWaitTime: 10000, // Brief wait for conference setup
        message: `I'm adding ${agent.name} to our call. They'll be with us in just a moment.`
      };

    } catch (error) {
      logger.error('Error executing conference transfer:', error);
      
      // Fallback to cold transfer
      return await this.executeColdTransfer(transferRecord, agent);
    }
  }

  async createTransferUrl(transferRecord, agent) {
    // In production, this would create a proper transfer endpoint
    const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
    return `${baseUrl}/webhooks/twilio/voice/transfer?` +
           `transferId=${transferRecord.id}&` +
           `agentId=${agent.id}&` +
           `sessionId=${transferRecord.sessionId}`;
  }

  async createConferenceUrl(conferenceName, transferRecord) {
    const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
    return `${baseUrl}/webhooks/twilio/voice/conference?` +
           `conference=${conferenceName}&` +
           `transferId=${transferRecord.id}&` +
           `role=customer`;
  }

  async addAgentToConference(conferenceName, agent) {
    try {
      // In production, this would dial the agent and add them to conference
      const call = await this.twilioClient.calls.create({
        to: agent.phoneNumber,
        from: process.env.TWILIO_PHONE_NUMBER,
        twiml: `
          <Response>
            <Say voice="alice">You have an incoming transfer. Joining conference now.</Say>
            <Dial>
              <Conference>${conferenceName}</Conference>
            </Dial>
          </Response>
        `
      });

      logger.info('Agent added to conference', {
        conferenceName,
        agentId: agent.id,
        callSid: call.sid
      });

      return call.sid;

    } catch (error) {
      logger.error('Error adding agent to conference:', error);
      throw error;
    }
  }

  async waitForAgentReady(agentId, timeoutMs = 30000) {
    // In production, this would wait for agent confirmation
    // For now, simulate with a delay
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        // Simulate 90% success rate
        if (Math.random() > 0.1) {
          resolve(true);
        } else {
          reject(new Error('Agent not ready within timeout'));
        }
      }, 2000); // 2 second simulation
    });
  }

  assessUrgency(conversationContext) {
    const urgencyIndicators = {
      high: ['urgent', 'emergency', 'critical', 'immediate', 'asap'],
      medium: ['important', 'soon', 'quickly', 'priority'],
      low: ['when possible', 'no rush', 'eventually']
    };

    const conversationText = (conversationContext.conversationHistory || [])
      .map(turn => turn.userMessage)
      .join(' ')
      .toLowerCase();

    for (const [level, indicators] of Object.entries(urgencyIndicators)) {
      if (indicators.some(indicator => conversationText.includes(indicator))) {
        return level;
      }
    }

    // Check emotional context
    const emotion = conversationContext.emotionalContext?.userEmotion;
    if (['frustrated', 'angry', 'urgent'].includes(emotion)) {
      return 'high';
    }

    return 'medium';
  }

  categorizeTransfer(reason, conversationContext) {
    const categories = {
      technical: ['technical', 'bug', 'error', 'not working', 'broken'],
      billing: ['billing', 'payment', 'charge', 'invoice', 'refund'],
      account: ['account', 'login', 'password', 'access', 'profile'],
      sales: ['purchase', 'buy', 'pricing', 'upgrade', 'plan'],
      complaint: ['complaint', 'unhappy', 'dissatisfied', 'problem'],
      general: []
    };

    const reasonText = (reason || '').toLowerCase();
    const conversationText = (conversationContext.conversationHistory || [])
      .map(turn => turn.userMessage)
      .join(' ')
      .toLowerCase();

    const allText = `${reasonText} ${conversationText}`;

    for (const [category, keywords] of Object.entries(categories)) {
      if (category === 'general') continue;
      if (keywords.some(keyword => allText.includes(keyword))) {
        return category;
      }
    }

    return 'general';
  }

  calculateConfidenceLevel(conversationContext) {
    const history = conversationContext.conversationHistory || [];
    
    if (history.length === 0) return 0;

    const confidenceScores = history
      .filter(turn => turn.confidence !== undefined)
      .map(turn => turn.confidence);

    if (confidenceScores.length === 0) return 0.5;

    return confidenceScores.reduce((sum, conf) => sum + conf, 0) / confidenceScores.length;
  }

  estimateWaitTime(agent) {
    // Base wait time on agent's current workload
    const baseWaitTime = 30000; // 30 seconds
    const workloadMultiplier = 1 + (agent.activeCallCount * 0.5);
    
    return Math.round(baseWaitTime * workloadMultiplier);
  }

  async handleTransferComplete(transferId, outcome, duration = 0) {
    try {
      const transferRecord = this.activeTransfers.get(transferId);
      
      if (!transferRecord) {
        logger.warn('Transfer completion for unknown transfer', { transferId });
        return;
      }

      transferRecord.status = outcome === 'success' ? 'completed' : 'failed';
      transferRecord.completedAt = new Date().toISOString();
      transferRecord.duration = duration;

      // Update statistics
      if (outcome === 'success') {
        this.updateAverageTransferTime(duration);
      }

      // Record in conversation memory
      if (transferRecord.context?.customerInfo?.phoneNumber) {
        await conversationMemoryService.recordInteraction(
          transferRecord.context.customerInfo.phoneNumber,
          {
            sessionId: transferRecord.sessionId,
            transferId,
            outcome: 'transferred',
            transferDuration: duration,
            transferType: transferRecord.transferType,
            transferReason: transferRecord.reason,
            agentId: transferRecord.toAgent
          }
        );
      }

      logger.info('Transfer completed', {
        transferId,
        outcome,
        duration,
        transferType: transferRecord.transferType
      });

      // Clean up after delay
      setTimeout(() => {
        this.activeTransfers.delete(transferId);
      }, 300000); // 5 minutes

      return transferRecord;

    } catch (error) {
      logger.error('Error handling transfer completion:', error);
    }
  }

  updateAverageTransferTime(duration) {
    const totalTransfers = this.transferStats.successfulTransfers;
    const currentAvg = this.transferStats.averageTransferTime;
    
    this.transferStats.averageTransferTime = 
      ((currentAvg * (totalTransfers - 1)) + duration) / totalTransfers;
  }

  getTransferStats() {
    return {
      ...this.transferStats,
      activeTransfers: this.activeTransfers.size,
      successRate: this.transferStats.totalTransfers > 0 
        ? (this.transferStats.successfulTransfers / this.transferStats.totalTransfers) * 100 
        : 0,
      timestamp: new Date().toISOString()
    };
  }

  getActiveTransfers() {
    const transfers = [];
    for (const [transferId, transferRecord] of this.activeTransfers.entries()) {
      transfers.push({
        transferId,
        ...transferRecord,
        elapsed: Date.now() - new Date(transferRecord.createdAt).getTime()
      });
    }
    return transfers;
  }
}

module.exports = new CallTransferService();