const twilio = require('twilio');
const logger = require('../utils/logger');
const Campaign = require('../models/Campaign');
const Contact = require('../models/Contact');
const CampaignContact = require('../models/CampaignContact');
const { Call } = require('../models');
const sessionService = require('./sessionService');
const conversationContextService = require('./conversationContextService');
const voiceProfileService = require('./voiceProfileService');

class OutboundCallEngine {
  constructor() {
    this.twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    this.isRunning = false;
    this.activeDialers = new Map();
    this.callQueue = [];
    this.dialerStats = {
      totalCallsInitiated: 0,
      successfulConnections: 0,
      failedCalls: 0,
      averageCallDuration: 0,
      currentActiveCalls: 0
    };
    
    // Dialer settings
    this.settings = {
      maxConcurrentCalls: parseInt(process.env.MAX_CONCURRENT_CALLS) || 10,
      callTimeoutSeconds: parseInt(process.env.CALL_TIMEOUT_SECONDS) || 30,
      retryDelayMinutes: parseInt(process.env.RETRY_DELAY_MINUTES) || 5,
      voicemailDetectionEnabled: process.env.VOICEMAIL_DETECTION === 'true'
    };
  }

  async startDialer() {
    if (this.isRunning) {
      logger.warn('Outbound dialer is already running');
      return false;
    }

    this.isRunning = true;
    logger.info('Starting outbound call engine');

    // Start the main dialer loop
    this.dialerInterval = setInterval(() => {
      this.processCallQueue();
    }, 10000); // Check every 10 seconds

    // Start campaign processors
    this.campaignInterval = setInterval(() => {
      this.processCampaigns();
    }, 30000); // Process campaigns every 30 seconds

    return true;
  }

  async stopDialer() {
    if (!this.isRunning) {
      logger.warn('Outbound dialer is not running');
      return false;
    }

    this.isRunning = false;
    logger.info('Stopping outbound call engine');

    // Clear intervals
    if (this.dialerInterval) clearInterval(this.dialerInterval);
    if (this.campaignInterval) clearInterval(this.campaignInterval);

    // Wait for active calls to complete or timeout
    await this.waitForActiveCalls(30000); // 30 second timeout

    return true;
  }

  async processCampaigns() {
    try {
      // Get all active campaigns
      const activeCampaigns = await Campaign.findAll({
        where: { status: 'active' }
      });

      for (const campaign of activeCampaigns) {
        if (campaign.canCallNow()) {
          await this.processCampaign(campaign);
        }
      }

    } catch (error) {
      logger.error('Error processing campaigns:', error);
    }
  }

  async processCampaign(campaign) {
    try {
      logger.debug('Processing campaign', { campaignId: campaign.id, name: campaign.name });

      // Calculate available call capacity for this campaign
      const campaignCapacity = Math.floor(this.settings.maxConcurrentCalls * 0.8); // Reserve 20% for inbound
      const currentCampaignCalls = this.getCurrentCampaignCalls(campaign.id);
      const availableSlots = campaignCapacity - currentCampaignCalls;

      if (availableSlots <= 0) {
        logger.debug('No available call slots for campaign', { campaignId: campaign.id });
        return;
      }

      // Get pending contacts for this campaign
      const pendingContacts = await this.getPendingContacts(campaign.id, availableSlots);

      // Process contacts based on dialer type
      switch (campaign.dialerType) {
        case 'preview':
          await this.processPreviewDialer(campaign, pendingContacts);
          break;
        case 'progressive':
          await this.processProgressiveDialer(campaign, pendingContacts);
          break;
        case 'predictive':
          await this.processPredictiveDialer(campaign, pendingContacts);
          break;
        default:
          logger.error('Unknown dialer type', { dialerType: campaign.dialerType });
      }

    } catch (error) {
      logger.error('Error processing campaign:', error, { campaignId: campaign.id });
    }
  }

  async getPendingContacts(campaignId, limit = 10) {
    try {
      return await CampaignContact.findAll({
        where: {
          campaignId,
          status: 'pending'
        },
        include: [{
          model: Contact,
          as: 'contact',
          where: { status: 'active', dncStatus: false }
        }],
        order: [
          ['priority', 'ASC'],
          ['nextAttemptAt', 'ASC'],
          ['createdAt', 'ASC']
        ],
        limit
      });

    } catch (error) {
      logger.error('Error getting pending contacts:', error);
      return [];
    }
  }

  async processProgressiveDialer(campaign, contacts) {
    // Progressive dialer: one call per available agent/slot
    for (const campaignContact of contacts) {
      if (this.getCurrentCampaignCalls(campaign.id) >= this.settings.maxConcurrentCalls) {
        break;
      }

      if (campaignContact.canAttemptCall()) {
        await this.initiateOutboundCall(campaign, campaignContact);
      }
    }
  }

  async processPredictiveDialer(campaign, contacts) {
    // Predictive dialer: dial multiple contacts based on answer rate prediction
    const answerRate = await this.calculateAnswerRate(campaign.id);
    const agentAvailability = 1.0; // In a real system, this would come from agent management
    
    // Calculate optimal call multiplier
    const callMultiplier = Math.max(1, Math.min(3, 1 / Math.max(0.1, answerRate * agentAvailability)));
    const callsToMake = Math.floor(this.settings.maxConcurrentCalls * callMultiplier);

    let callsMade = 0;
    for (const campaignContact of contacts) {
      if (callsMade >= callsToMake) break;
      
      if (campaignContact.canAttemptCall()) {
        await this.initiateOutboundCall(campaign, campaignContact);
        callsMade++;
      }
    }
  }

  async processPreviewDialer(campaign, contacts) {
    // Preview dialer: requires agent interaction before dialing
    // For now, we'll implement as progressive since we don't have agent interface
    logger.info('Preview dialer not fully implemented, using progressive mode');
    await this.processProgressiveDialer(campaign, contacts);
  }

  async initiateOutboundCall(campaign, campaignContact) {
    try {
      const contact = campaignContact.contact || await Contact.findByPk(campaignContact.contactId);
      
      if (!contact || !contact.canBeCalled()) {
        logger.warn('Contact unavailable for calling', { 
          contactId: campaignContact.contactId,
          contactStatus: contact?.status 
        });
        return null;
      }

      logger.info('Initiating outbound call', {
        campaignId: campaign.id,
        contactId: contact.id,
        phoneNumber: contact.phoneNumber,
        attempt: campaignContact.attemptCount + 1
      });

      // Create session for this outbound call
      const sessionId = await sessionService.createSession(
        null, // No CallSid yet
        contact.phoneNumber,
        'outbound',
        {
          campaignId: campaign.id,
          contactId: contact.id,
          campaignContactId: campaignContact.id
        }
      );

      // Get voice profile for campaign
      const voiceProfile = campaign.voiceProfileId 
        ? await voiceProfileService.getProfile(campaign.voiceProfileId)
        : await voiceProfileService.getDefaultProfile();

      // Prepare call parameters
      const callParams = {
        to: contact.phoneNumber,
        from: process.env.TWILIO_PHONE_NUMBER,
        url: `${process.env.BASE_URL}/webhooks/twilio/voice/outbound?sessionId=${sessionId}&campaignId=${campaign.id}`,
        statusCallback: `${process.env.BASE_URL}/webhooks/twilio/voice/status`,
        statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
        timeout: this.settings.callTimeoutSeconds,
        record: campaign.recordCalls || false
      };

      // Add voicemail detection if enabled
      if (this.settings.voicemailDetectionEnabled) {
        callParams.machineDetection = 'Enable';
        callParams.machineDetectionTimeout = 30;
        callParams.machineDetectionSpeechThreshold = 2400;
        callParams.machineDetectionSpeechEndThreshold = 1200;
      }

      // Make the call
      const call = await this.twilioClient.calls.create(callParams);

      // Create call record in database
      await Call.create({
        twilioCallSid: call.sid,
        fromNumber: callParams.from,
        toNumber: callParams.to,
        direction: 'outbound',
        status: 'initiated',
        sessionId,
        campaignId: campaign.id,
        contactId: contact.id
      });

      // Update campaign contact
      campaignContact.status = 'calling';
      campaignContact.lastAttemptAt = new Date();
      await campaignContact.save();

      // Track the call
      this.trackActiveCall(call.sid, {
        campaignId: campaign.id,
        contactId: contact.id,
        sessionId,
        startTime: new Date()
      });

      // Update statistics
      this.dialerStats.totalCallsInitiated++;
      this.dialerStats.currentActiveCalls++;

      logger.info('Outbound call initiated successfully', {
        callSid: call.sid,
        campaignId: campaign.id,
        contactId: contact.id,
        sessionId
      });

      return {
        callSid: call.sid,
        sessionId,
        contact,
        campaign
      };

    } catch (error) {
      logger.error('Error initiating outbound call:', error, {
        campaignId: campaign.id,
        contactId: campaignContact.contactId
      });

      // Update campaign contact with failure
      campaignContact.addCallOutcome('failed', 0, null, error.message);
      campaignContact.scheduleNextAttempt(campaign.retryIntervalHours);
      await campaignContact.save();

      this.dialerStats.failedCalls++;
      return null;
    }
  }

  async handleCallStatusUpdate(callSid, status, duration = 0) {
    try {
      const callInfo = this.activeDialers.get(callSid);
      
      if (!callInfo) {
        logger.warn('Call status update for unknown call', { callSid, status });
        return;
      }

      logger.info('Outbound call status update', { callSid, status, duration });

      // Update call record
      await Call.update(
        { status, duration },
        { where: { twilioCallSid: callSid } }
      );

      // Update campaign contact based on status
      const campaignContact = await CampaignContact.findByPk(callInfo.campaignContactId);
      const contact = await Contact.findByPk(callInfo.contactId);

      if (campaignContact && contact) {
        let outcome = this.mapTwilioStatusToOutcome(status);
        let connected = ['completed', 'in-progress'].includes(status);

        campaignContact.addCallOutcome(outcome, duration, callSid);
        
        if (connected) {
          this.dialerStats.successfulConnections++;
        }

        // Update contact call history
        contact.updateCallHistory(outcome, connected);
        
        // Schedule next attempt if needed
        if (!connected && campaignContact.canAttemptCall()) {
          const campaign = await Campaign.findByPk(callInfo.campaignId);
          campaignContact.scheduleNextAttempt(campaign?.retryIntervalHours || 24);
        }

        await campaignContact.save();
        await contact.save();
      }

      // Handle call completion
      if (['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(status)) {
        this.handleCallCompletion(callSid, status, duration);
      }

    } catch (error) {
      logger.error('Error handling call status update:', error, { callSid, status });
    }
  }

  handleCallCompletion(callSid, status, duration) {
    const callInfo = this.activeDialers.get(callSid);
    
    if (callInfo) {
      // Update statistics
      this.dialerStats.currentActiveCalls--;
      this.updateAverageCallDuration(duration);
      
      // Remove from active calls
      this.activeDialers.delete(callSid);
      
      logger.info('Outbound call completed', {
        callSid,
        status,
        duration,
        campaignId: callInfo.campaignId
      });
    }
  }

  mapTwilioStatusToOutcome(twilioStatus) {
    const statusMap = {
      'completed': 'connected',
      'busy': 'busy',
      'no-answer': 'no_answer',
      'failed': 'failed',
      'canceled': 'failed'
    };
    
    return statusMap[twilioStatus] || 'failed';
  }

  async calculateAnswerRate(campaignId, days = 7) {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - days);

      const campaignContacts = await CampaignContact.findAll({
        where: {
          campaignId,
          lastAttemptAt: { [require('sequelize').Op.gte]: cutoffDate }
        }
      });

      if (campaignContacts.length === 0) return 0.3; // Default 30% answer rate

      const totalAttempts = campaignContacts.reduce((sum, cc) => sum + cc.attemptCount, 0);
      const connectedCalls = campaignContacts.filter(cc => cc.bestOutcome === 'connected').length;

      return connectedCalls / Math.max(1, totalAttempts);

    } catch (error) {
      logger.error('Error calculating answer rate:', error);
      return 0.3; // Default fallback
    }
  }

  getCurrentCampaignCalls(campaignId) {
    let count = 0;
    for (const [callSid, callInfo] of this.activeDialers.entries()) {
      if (callInfo.campaignId === campaignId) {
        count++;
      }
    }
    return count;
  }

  trackActiveCall(callSid, callInfo) {
    this.activeDialers.set(callSid, {
      ...callInfo,
      startTime: new Date()
    });
  }

  updateAverageCallDuration(duration) {
    const totalCalls = this.dialerStats.totalCallsInitiated;
    const currentAvg = this.dialerStats.averageCallDuration;
    
    this.dialerStats.averageCallDuration = 
      ((currentAvg * (totalCalls - 1)) + duration) / totalCalls;
  }

  async waitForActiveCalls(timeoutMs = 30000) {
    const startTime = Date.now();
    
    while (this.activeDialers.size > 0 && (Date.now() - startTime) < timeoutMs) {
      logger.info(`Waiting for ${this.activeDialers.size} active calls to complete...`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    if (this.activeDialers.size > 0) {
      logger.warn(`Timeout waiting for calls to complete. ${this.activeDialers.size} calls still active.`);
    }
  }

  processCallQueue() {
    // Process any queued calls (future enhancement)
    if (this.callQueue.length > 0) {
      logger.debug(`Processing call queue: ${this.callQueue.length} items`);
      // Implementation would go here
    }
  }

  getDialerStats() {
    return {
      ...this.dialerStats,
      isRunning: this.isRunning,
      activeCalls: this.activeDialers.size,
      queuedCalls: this.callQueue.length,
      timestamp: new Date().toISOString()
    };
  }

  getActiveCalls() {
    const calls = [];
    for (const [callSid, callInfo] of this.activeDialers.entries()) {
      calls.push({
        callSid,
        ...callInfo,
        duration: Math.floor((Date.now() - callInfo.startTime.getTime()) / 1000)
      });
    }
    return calls;
  }
}

module.exports = new OutboundCallEngine();