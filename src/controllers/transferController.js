const twilio = require('twilio');
const logger = require('../utils/logger');
const callTransferService = require('../services/callTransferService');
const agentManagementService = require('../services/agentManagementService');
const sessionService = require('../services/sessionService');
const conversationContextService = require('../services/conversationContextService');

const VoiceResponse = twilio.twiml.VoiceResponse;

class TransferController {
  async handleTransferRequest(req, res) {
    try {
      const { sessionId } = req.query;
      const transferRequest = req.body;

      logger.info('Transfer request received', { sessionId, transferRequest });

      if (!sessionId) {
        return res.status(400).json({
          success: false,
          error: 'Session ID is required'
        });
      }

      // Initiate the transfer
      const transferResult = await callTransferService.initiateTransfer(sessionId, transferRequest);

      res.json({
        success: transferResult.success,
        data: transferResult
      });

    } catch (error) {
      logger.error('Error handling transfer request:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  async handleTransferWebhook(req, res) {
    try {
      const { transferId, agentId, sessionId } = req.query;
      const { CallSid, From, To } = req.body;

      logger.info('Transfer webhook received', {
        transferId,
        agentId,
        sessionId,
        CallSid,
        From,
        To
      });

      // Get transfer context
      const activeTransfers = callTransferService.getActiveTransfers();
      const transfer = activeTransfers.find(t => t.transferId === transferId);

      if (!transfer) {
        logger.error('Transfer not found', { transferId });
        return this.handleTransferError(res, 'Transfer not found');
      }

      // Get agent information
      const agent = await agentManagementService.getAgent(agentId);
      if (!agent) {
        logger.error('Agent not found', { agentId });
        return this.handleTransferError(res, 'Agent not found');
      }

      // Create TwiML response for successful transfer
      const twiml = new VoiceResponse();

      // Welcome message for the customer
      const welcomeMessage = this.generateTransferWelcome(agent, transfer);
      twiml.say({ voice: 'alice' }, welcomeMessage);

      // Connect to agent
      const dial = twiml.dial({
        callerId: From,
        timeout: 30,
        action: `/webhooks/twilio/voice/transfer/result?transferId=${transferId}`,
        record: transfer.context.callInfo?.recordCalls || false
      });

      dial.number(agent.phoneNumber);

      // Update agent status
      await agentManagementService.incrementAgentCallCount(agentId);

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling transfer webhook:', error);
      return this.handleTransferError(res, 'Transfer processing error');
    }
  }

  async handleConferenceWebhook(req, res) {
    try {
      const { conference, transferId, role } = req.query;
      const { CallSid, From } = req.body;

      logger.info('Conference webhook received', {
        conference,
        transferId,
        role,
        CallSid,
        From
      });

      const twiml = new VoiceResponse();

      if (role === 'customer') {
        // Customer joining conference
        twiml.say({ voice: 'alice' }, 'Please hold while we add a specialist to your call.');
        
        const dial = twiml.dial();
        dial.conference(conference, {
          waitUrl: '/audio/hold-music.mp3',
          startConferenceOnEnter: false,
          endConferenceOnExit: true
        });
      } else {
        // Agent joining conference
        const dial = twiml.dial();
        dial.conference(conference, {
          startConferenceOnEnter: true,
          endConferenceOnExit: false
        });
      }

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling conference webhook:', error);
      return this.handleTransferError(res, 'Conference setup error');
    }
  }

  async handleTransferResult(req, res) {
    try {
      const { transferId } = req.query;
      const { DialCallStatus, DialCallDuration, CallSid } = req.body;

      logger.info('Transfer result received', {
        transferId,
        DialCallStatus,
        DialCallDuration,
        CallSid
      });

      // Update transfer record
      const outcome = DialCallStatus === 'completed' ? 'success' : 'failed';
      const duration = parseInt(DialCallDuration) || 0;

      await callTransferService.handleTransferComplete(transferId, outcome, duration);

      // Create appropriate response based on outcome
      const twiml = new VoiceResponse();

      if (outcome === 'success') {
        twiml.say({ voice: 'alice' }, 'Thank you for calling. Your call has been completed.');
      } else {
        // Transfer failed - provide fallback
        twiml.say({ voice: 'alice' }, 
          'I apologize, but we were unable to connect you to an agent at this time. ' +
          'Please try calling back later or leave a voicemail after the tone.'
        );
        
        // Could add voicemail recording here
        twiml.record({
          timeout: 10,
          maxLength: 120,
          playBeep: true,
          action: '/webhooks/twilio/voice/voicemail'
        });
      }

      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling transfer result:', error);
      return this.handleTransferError(res, 'Transfer completion error');
    }
  }

  // API endpoints for transfer management

  async getTransferStats(req, res) {
    try {
      const stats = callTransferService.getTransferStats();
      
      res.json({
        success: true,
        data: stats
      });

    } catch (error) {
      logger.error('Error getting transfer stats:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  async getActiveTransfers(req, res) {
    try {
      const transfers = callTransferService.getActiveTransfers();
      
      res.json({
        success: true,
        data: transfers
      });

    } catch (error) {
      logger.error('Error getting active transfers:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  async getAvailableAgents(req, res) {
    try {
      const criteria = {
        skills: req.query.skills ? req.query.skills.split(',') : [],
        priority: req.query.priority,
        urgency: req.query.urgency,
        department: req.query.department
      };

      const agents = await agentManagementService.getAvailableAgents(criteria);
      
      res.json({
        success: true,
        data: agents
      });

    } catch (error) {
      logger.error('Error getting available agents:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  async updateAgentStatus(req, res) {
    try {
      const { agentId } = req.params;
      const { status, metadata } = req.body;

      if (!agentId || !status) {
        return res.status(400).json({
          success: false,
          error: 'Agent ID and status are required'
        });
      }

      const agent = await agentManagementService.updateAgentStatus(agentId, status, metadata);
      
      res.json({
        success: true,
        data: agent
      });

    } catch (error) {
      logger.error('Error updating agent status:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  async getAgentStats(req, res) {
    try {
      const stats = await agentManagementService.getAgentStats();
      
      res.json({
        success: true,
        data: stats
      });

    } catch (error) {
      logger.error('Error getting agent stats:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  async getAgentNotifications(req, res) {
    try {
      const { agentId } = req.params;
      const notifications = await agentManagementService.getAgentNotifications(agentId);
      
      res.json({
        success: true,
        data: notifications
      });

    } catch (error) {
      logger.error('Error getting agent notifications:', error);
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  // Helper methods

  generateTransferWelcome(agent, transfer) {
    const context = transfer.context;
    const customerName = context.customerInfo?.name || context.customerInfo?.preferredName;
    
    let message = `Thank you for holding. `;
    
    if (transfer.transferType === 'warm') {
      message += `I've briefed ${agent.name} about your situation. `;
    }
    
    message += `You're now being connected to ${agent.name}`;
    
    if (agent.department) {
      message += ` from our ${agent.department.replace('_', ' ')} team`;
    }
    
    message += '. Please hold while we connect you.';

    return message;
  }

  handleTransferError(res, message) {
    const twiml = new VoiceResponse();
    twiml.say({ voice: 'alice' }, 
      `I apologize, but there was an error with the transfer. ${message}. ` +
      'Please try calling back later.'
    );
    twiml.hangup();

    res.type('text/xml');
    res.send(twiml.toString());
  }

  // Integration method for the main conversation flow
  async initiateTransferFromConversation(sessionId, reason, priority = 'medium') {
    try {
      // This method can be called from the conversation flow service
      // when the AI determines a transfer is needed

      const transferRequest = {
        transferType: 'cold', // Default to cold transfer
        reason,
        priority,
        skillsRequired: this.inferSkillsFromReason(reason),
        urgency: this.inferUrgencyFromReason(reason)
      };

      const result = await callTransferService.initiateTransfer(sessionId, transferRequest);
      
      logger.info('Transfer initiated from conversation', {
        sessionId,
        reason,
        success: result.success
      });

      return result;

    } catch (error) {
      logger.error('Error initiating transfer from conversation:', error);
      throw error;
    }
  }

  inferSkillsFromReason(reason) {
    const reasonLower = reason.toLowerCase();
    const skills = [];

    if (reasonLower.includes('technical') || reasonLower.includes('bug') || reasonLower.includes('error')) {
      skills.push('technical');
    }
    if (reasonLower.includes('billing') || reasonLower.includes('payment') || reasonLower.includes('refund')) {
      skills.push('billing');
    }
    if (reasonLower.includes('sales') || reasonLower.includes('purchase') || reasonLower.includes('upgrade')) {
      skills.push('sales');
    }
    if (reasonLower.includes('complaint') || reasonLower.includes('dissatisfied')) {
      skills.push('customer_service', 'complaints');
    }

    return skills.length > 0 ? skills : ['general'];
  }

  inferUrgencyFromReason(reason) {
    const reasonLower = reason.toLowerCase();
    
    if (reasonLower.includes('urgent') || reasonLower.includes('emergency') || reasonLower.includes('critical')) {
      return 'high';
    }
    if (reasonLower.includes('important') || reasonLower.includes('soon')) {
      return 'medium';
    }
    
    return 'normal';
  }
}

module.exports = new TransferController();