const twilio = require('twilio');
const logger = require('../utils/logger');
const Campaign = require('../models/Campaign');
const Contact = require('../models/Contact');
const CampaignContact = require('../models/CampaignContact');
const sessionService = require('../services/sessionService');
const conversationContextService = require('../services/conversationContextService');
const conversationFlowService = require('../services/conversationFlowService');
const conversationMemoryService = require('../services/conversationMemoryService');
const voiceProfileService = require('../services/voiceProfileService');
const responseCacheService = require('../services/responseCacheService');
const ssmlService = require('../services/ssmlService');
const outboundCallEngine = require('../services/outboundCallEngine');

const VoiceResponse = twilio.twiml.VoiceResponse;

class OutboundCallController {
  async handleOutboundCall(req, res) {
    try {
      const { CallSid, From, To, AnsweredBy } = req.body;
      const { sessionId, campaignId } = req.query;

      logger.info('Outbound call answered', { 
        CallSid, 
        From, 
        To, 
        AnsweredBy,
        sessionId,
        campaignId 
      });

      // Handle voicemail detection
      if (AnsweredBy === 'machine_start') {
        return await this.handleVoicemail(req, res);
      }

      // Get campaign and contact information
      const campaign = await Campaign.findByPk(campaignId);
      const session = await sessionService.getSession(sessionId);
      
      if (!campaign || !session) {
        logger.error('Campaign or session not found', { campaignId, sessionId });
        return this.handleError(res, 'Campaign or session not found');
      }

      // Check if session metadata exists and has contactId
      if (!session.metadata || !session.metadata.contactId) {
        logger.error('Session metadata missing or invalid', { 
          sessionId, 
          metadata: session.metadata 
        });
        return this.handleError(res, 'Session metadata invalid');
      }

      const contact = await Contact.findByPk(session.metadata.contactId);
      if (!contact) {
        logger.error('Contact not found', { contactId: session.metadata.contactId });
        return this.handleError(res, 'Contact not found');
      }

      // Initialize conversation context for outbound call
      await conversationContextService.createConversationContext(sessionId, {
        phoneNumber: contact.phoneNumber,
        direction: 'outbound',
        campaignId,
        contactId: contact.id,
        callType: 'campaign_call',
        personalInfo: {
          name: contact.getFullName(),
          preferredName: contact.preferredName || contact.firstName
        }
      });

      // Get user memory for personalization
      const userMemory = await conversationMemoryService.getUserMemory(contact.phoneNumber);

      // Get campaign voice profile
      const voiceProfile = campaign.voiceProfileId 
        ? await voiceProfileService.getProfile(campaign.voiceProfileId)
        : await voiceProfileService.getDefaultProfile();

      // Create TwiML response
      const twiml = new VoiceResponse();
      
      // Generate personalized greeting
      const greeting = await this.generateCampaignGreeting(campaign, contact, userMemory);
      
      // Start conversation with gather
      const gather = twiml.gather({
        input: 'speech',
        speechTimeout: 'auto',
        speechModel: 'phone_call',
        enhanced: true,
        action: `/webhooks/twilio/voice/outbound/gather?sessionId=${sessionId}&campaignId=${campaignId}`,
        method: 'POST'
      });

      // Add greeting with voice profile
      if (greeting && voiceProfile) {
        const greetingSSML = ssmlService.createConversationalSSML(greeting.text, {
          isGreeting: true,
          isOutbound: true,
          campaignType: campaign.type,
          personalName: contact.preferredName || contact.firstName
        });
        
        gather.say({
          voice: voiceProfile.voiceSettings.voice || 'alice'
        }, greetingSSML);
      } else {
        const defaultGreeting = `Hello${contact.firstName ? ' ' + contact.firstName : ''}! This is your AI assistant calling. How are you today?`;
        gather.say({
          voice: 'alice'
        }, defaultGreeting);
      }

      // Fallback if no response
      twiml.say({
        voice: 'alice'
      }, 'I didn\'t hear a response. I\'ll try calling you again later. Have a great day!');
      
      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling outbound call:', error);
      return this.handleError(res, 'Error processing outbound call');
    }
  }

  async handleOutboundGather(req, res) {
    try {
      const { SpeechResult, Confidence, CallSid } = req.body;
      const { sessionId, campaignId } = req.query;

      logger.info('Outbound speech input received', { 
        sessionId, 
        campaignId,
        CallSid, 
        SpeechResult, 
        Confidence 
      });

      if (!sessionId || !campaignId) {
        throw new Error('Missing session ID or campaign ID');
      }

      // Get session, campaign, and contact
      const session = await sessionService.getSession(sessionId);
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!session || !campaign) {
        throw new Error('Session or campaign not found');
      }

      // Check if session metadata exists and has contactId
      if (!session.metadata || !session.metadata.contactId) {
        logger.error('Session metadata missing or invalid in gather', { 
          sessionId, 
          metadata: session.metadata 
        });
        throw new Error('Session metadata invalid');
      }

      const contact = await Contact.findByPk(session.metadata.contactId);
      const voiceProfile = campaign.voiceProfileId 
        ? await voiceProfileService.getProfile(campaign.voiceProfileId)
        : await voiceProfileService.getDefaultProfile();

      // Get conversation context
      const conversationContext = await conversationContextService.getConversationContext(sessionId);
      
      if (!conversationContext) {
        throw new Error('Conversation context not found');
      }

      // Add campaign context to conversation
      conversationContext.campaignContext = {
        campaignType: campaign.type,
        campaignName: campaign.name,
        isOutbound: true,
        greetingScript: campaign.greetingScript
      };

      // Process conversation through AI flow with campaign context
      const flowResult = await conversationFlowService.processConversationTurn(
        sessionId,
        SpeechResult,
        conversationContext
      );

      // Add campaign-specific context to the flow result
      if (campaign.type === 'survey') {
        flowResult.campaignGoal = 'collect_survey_responses';
      } else if (campaign.type === 'marketing') {
        flowResult.campaignGoal = 'present_offer';
      } else if (campaign.type === 'reminder') {
        flowResult.campaignGoal = 'deliver_reminder';
      }

      // Update conversation turn with campaign context
      await conversationContextService.addConversationTurn(
        sessionId,
        SpeechResult,
        flowResult.response.text,
        {
          intent: flowResult.intent,
          confidence: parseFloat(Confidence) || 0,
          processingTime: flowResult.processingTime,
          campaignType: campaign.type,
          campaignId
        }
      );

      // Handle different response types
      const twiml = new VoiceResponse();

      // Check for campaign-specific outcomes
      if (this.shouldEndCampaignCall(flowResult, campaign)) {
        return await this.handleCampaignCallEnd(res, twiml, flowResult, campaign, contact, voiceProfile, session);
      }

      if (flowResult.response.requiresTransfer) {
        return await this.handleCampaignTransfer(res, twiml, flowResult, campaign, contact, voiceProfile);
      }

      // Continue campaign conversation
      const voiceResponse = await this.generateVoiceResponse(
        flowResult.response.text, 
        voiceProfile, 
        {
          conversationContext,
          sessionId,
          campaignType: campaign.type,
          isOutbound: true
        }
      );

      const gather = twiml.gather({
        input: 'speech',
        speechTimeout: 'auto',
        speechModel: 'phone_call',
        enhanced: true,
        action: `/webhooks/twilio/voice/outbound/gather?sessionId=${sessionId}&campaignId=${campaignId}`,
        method: 'POST'
      });

      this.addResponseToTwiML(gather, voiceResponse);

      // Fallback message
      const fallback = await responseCacheService.getCommonPhrase('outbound_closing');
      const fallbackResponse = await this.generateVoiceResponse(
        fallback?.text || 'Thank you for your time. Have a wonderful day!', 
        voiceProfile, 
        { isClosing: true, isOutbound: true }
      );
      
      this.addResponseToTwiML(twiml, fallbackResponse);
      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling outbound gather:', error);
      return this.handleError(res, 'Error processing speech input');
    }
  }

  async handleVoicemail(req, res) {
    try {
      const { CallSid } = req.body;
      const { sessionId, campaignId } = req.query;

      logger.info('Voicemail detected on outbound call', { CallSid, sessionId, campaignId });

      const campaign = await Campaign.findByPk(campaignId);
      const session = await sessionService.getSession(sessionId);
      
      if (campaign && session && session.metadata && session.metadata.contactId) {
        const contact = await Contact.findByPk(session.metadata.contactId);
        
        // Update campaign contact with voicemail outcome
        const campaignContact = await CampaignContact.findOne({
          where: { campaignId, contactId: contact.id }
        });
        
        if (campaignContact) {
          campaignContact.addCallOutcome('voicemail', 0, CallSid, 'Voicemail detected');
          campaignContact.scheduleNextAttempt(campaign.retryIntervalHours);
          await campaignContact.save();
        }
      }

      // Create voicemail message
      const twiml = new VoiceResponse();
      
      const voicemailMessage = campaign?.voicemailMessage || 
        `Hello! This is an AI assistant calling about ${campaign?.name || 'an important matter'}. Please call us back when you have a moment. Thank you!`;
      
      twiml.say({ voice: 'alice' }, voicemailMessage);
      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling voicemail:', error);
      return this.handleError(res, 'Error processing voicemail');
    }
  }

  async handleCallStatus(req, res) {
    try {
      const { CallSid, CallStatus, CallDuration } = req.body;
      
      logger.info('Outbound call status update', { CallSid, CallStatus, CallDuration });

      // Update call engine with status
      await outboundCallEngine.handleCallStatusUpdate(
        CallSid, 
        CallStatus, 
        parseInt(CallDuration) || 0
      );

      res.status(200).send('OK');

    } catch (error) {
      logger.error('Error handling outbound call status:', error);
      res.status(500).send('Error');
    }
  }

  async generateCampaignGreeting(campaign, contact, userMemory) {
    try {
      // Use campaign-specific greeting if available
      if (campaign.greetingScript) {
        return {
          text: this.personalizeGreeting(campaign.greetingScript, contact, userMemory)
        };
      }

      // Generate greeting based on campaign type
      let greeting;
      const name = contact.preferredName || contact.firstName || '';
      
      switch (campaign.type) {
        case 'survey':
          greeting = `Hello${name ? ' ' + name : ''}! I'm calling to get your valuable feedback in a quick survey. Do you have just a few minutes?`;
          break;
        case 'reminder':
          greeting = `Hi${name ? ' ' + name : ''}! This is a friendly reminder call. I hope I'm catching you at a good time.`;
          break;
        case 'marketing':
          greeting = `Hello${name ? ' ' + name : ''}! I'm calling with some exciting news that I think you'll be interested in. How are you doing today?`;
          break;
        case 'follow_up':
          greeting = `Hi${name ? ' ' + name : ''}! I'm following up on our previous conversation. I hope you're doing well.`;
          break;
        default:
          greeting = `Hello${name ? ' ' + name : ''}! I'm your AI assistant calling about ${campaign.name}. How are you today?`;
      }

      return { text: greeting };

    } catch (error) {
      logger.error('Error generating campaign greeting:', error);
      return {
        text: `Hello! This is your AI assistant calling. How are you today?`
      };
    }
  }

  personalizeGreeting(template, contact, userMemory) {
    let personalized = template;
    
    // Replace placeholders
    personalized = personalized.replace(/\{name\}/g, contact.getDisplayName());
    personalized = personalized.replace(/\{firstName\}/g, contact.firstName || '');
    personalized = personalized.replace(/\{lastName\}/g, contact.lastName || '');
    personalized = personalized.replace(/\{preferredName\}/g, contact.preferredName || contact.firstName || '');
    
    // Add user memory context if available
    if (userMemory?.personalInfo?.name) {
      personalized = personalized.replace(/\{rememberedName\}/g, userMemory.personalInfo.name);
    }

    return personalized;
  }

  shouldEndCampaignCall(flowResult, campaign) {
    // Campaign-specific end conditions
    if (flowResult.response.shouldEndCall) return true;
    
    // Check for campaign completion keywords
    const completionKeywords = {
      survey: ['completed', 'finished', 'done', 'no more questions'],
      marketing: ['not interested', 'remove me', 'stop calling'],
      reminder: ['acknowledged', 'got it', 'understand']
    };
    
    const keywords = completionKeywords[campaign.type] || [];
    const responseText = flowResult.response.text.toLowerCase();
    
    return keywords.some(keyword => responseText.includes(keyword));
  }

  async handleCampaignCallEnd(res, twiml, flowResult, campaign, contact, voiceProfile, session) {
    // Mark campaign contact as completed if successful
    const campaignContact = await CampaignContact.findOne({
      where: { 
        campaignId: campaign.id, 
        contactId: contact.id 
      }
    });

    if (campaignContact) {
      // Check if this was a successful campaign outcome
      const wasSuccessful = this.evaluateCampaignSuccess(flowResult, campaign);
      
      if (wasSuccessful) {
        campaignContact.markConverted(null, 'Campaign goal achieved');
      }
      
      campaignContact.status = 'completed';
      await campaignContact.save();
    }

    // Generate closing message
    const closingMessage = await this.generateVoiceResponse(
      flowResult.response.text, 
      voiceProfile, 
      { isClosing: true, isOutbound: true, campaignType: campaign.type }
    );
    
    this.addResponseToTwiML(twiml, closingMessage);
    twiml.hangup();

    // Finalize conversation
    const conversationContext = await conversationContextService.getConversationContext(session.sessionId);
    await this.finalizeOutboundConversation(session.sessionId, conversationContext, flowResult, campaign);

    res.type('text/xml');
    return res.send(twiml.toString());
  }

  async handleCampaignTransfer(res, twiml, flowResult, campaign, contact, voiceProfile) {
    const transferMessage = await this.generateVoiceResponse(
      flowResult.response.text, 
      voiceProfile, 
      { isTransfer: true, isOutbound: true }
    );
    
    this.addResponseToTwiML(twiml, transferMessage);
    // In production, add actual transfer logic here
    twiml.hangup();

    res.type('text/xml');
    return res.send(twiml.toString());
  }

  evaluateCampaignSuccess(flowResult, campaign) {
    // Simple success evaluation based on campaign type
    const successIndicators = {
      survey: flowResult.functionsUsed?.includes('survey_response'),
      marketing: flowResult.intent === 'interested' || flowResult.intent === 'purchase',
      reminder: flowResult.intent === 'acknowledged',
      follow_up: flowResult.intent === 'satisfied'
    };

    return successIndicators[campaign.type] || false;
  }

  async finalizeOutboundConversation(sessionId, conversationContext, flowResult, campaign) {
    try {
      // Record interaction with campaign context
      const interactionData = {
        sessionId,
        duration: conversationContext.duration || 0,
        turnCount: conversationContext.conversationHistory?.length || 0,
        intent: flowResult.intent || 'general',
        outcome: 'completed',
        
        // Campaign-specific data
        campaignType: campaign.type,
        campaignId: campaign.id,
        isOutbound: true,
        
        // Standard data
        userEmotion: conversationContext.emotionalContext?.userEmotion || 'neutral',
        functionsUsed: flowResult.functionsUsed || [],
        metadata: {
          campaignName: campaign.name,
          dialerType: campaign.dialerType,
          endReason: 'campaign_completed'
        }
      };

      if (conversationContext.phoneNumber) {
        await conversationMemoryService.recordInteraction(
          conversationContext.phoneNumber, 
          interactionData
        );
      }

      logger.info('Outbound conversation finalized', {
        sessionId,
        campaignId: campaign.id,
        outcome: interactionData.outcome
      });

    } catch (error) {
      logger.error('Error finalizing outbound conversation:', error);
    }
  }

  // Helper methods (reused from TwilioController)
  async generateVoiceResponse(text, voiceProfile, options = {}) {
    try {
      const ssml = ssmlService.createConversationalSSML(
        text, 
        { 
          ...options.conversationContext || {},
          isOutbound: options.isOutbound,
          campaignType: options.campaignType
        }
      );

      return {
        text: ssml,
        cached: false,
        voiceSettings: voiceProfile?.voiceSettings || { voice: 'alice' }
      };

    } catch (error) {
      logger.error('Error generating voice response:', error);
      return {
        text,
        cached: false,
        voiceSettings: { voice: 'alice' },
        error: error.message
      };
    }
  }

  addResponseToTwiML(twimlElement, voiceResponse) {
    try {
      const voiceSettings = voiceResponse.voiceSettings || { voice: 'alice' };
      
      const sayOptions = {
        voice: voiceSettings.voice || 'alice'
      };

      if (voiceSettings.rate) sayOptions.rate = voiceSettings.rate;
      if (voiceSettings.pitch) sayOptions.pitch = voiceSettings.pitch;

      twimlElement.say(sayOptions, voiceResponse.text);

    } catch (error) {
      logger.error('Error adding response to TwiML:', error);
      twimlElement.say({ voice: 'alice' }, 
        typeof voiceResponse === 'string' ? voiceResponse : voiceResponse.text
      );
    }
  }

  handleError(res, message) {
    const twiml = new VoiceResponse();
    twiml.say({ voice: 'alice' }, `I'm sorry, there was an error. ${message}`);
    twiml.hangup();

    res.type('text/xml');
    res.send(twiml.toString());
  }
}

module.exports = new OutboundCallController();