const twilio = require('twilio');
const logger = require('../utils/logger');
const sessionService = require('../services/sessionService');
const callService = require('../services/callService');
const speechProcessingService = require('../services/speechProcessingService');
const voiceProfileService = require('../services/voiceProfileService');
const responseCacheService = require('../services/responseCacheService');
const ssmlService = require('../services/ssmlService');
const conversationContextService = require('../services/conversationContextService');
const conversationFlowService = require('../services/conversationFlowService');
const conversationMemoryService = require('../services/conversationMemoryService');
const conversationQualityService = require('../services/conversationQualityService');

const VoiceResponse = twilio.twiml.VoiceResponse;

class TwilioController {
  async handleIncomingCall(req, res) {
    try {
      const { CallSid, From, To, Direction } = req.body;
      
      logger.info('Incoming call received', { CallSid, From, To, Direction });

      // Create session for this call
      const sessionId = await sessionService.createSession(CallSid, From, 'inbound');
      
      // Create call record
      const call = await callService.createCall({
        twilioCallSid: CallSid,
        fromNumber: From,
        toNumber: To,
        direction: 'inbound',
        status: 'answered'
      });

      // Initialize conversation context
      await conversationContextService.createConversationContext(sessionId, {
        phoneNumber: From,
        direction: 'inbound',
        callId: call.id
      });

      // Get user memory for personalization
      const userMemory = await conversationMemoryService.getUserMemory(From);

      // Get appropriate voice profile and greeting
      const voiceProfile = await voiceProfileService.getDefaultProfile();
      const greeting = await responseCacheService.getCommonPhrase('greeting_hello');
      
      // Create TwiML response
      const twiml = new VoiceResponse();
      
      // Initial greeting and gather input
      const gather = twiml.gather({
        input: 'speech',
        speechTimeout: 'auto',
        speechModel: 'phone_call',
        enhanced: true,
        action: `/webhooks/twilio/voice/gather?sessionId=${sessionId}`,
        method: 'POST'
      });

      // Generate greeting with voice profile
      if (greeting && voiceProfile) {
        const greetingSSML = ssmlService.createConversationalSSML(greeting.text, {
          isGreeting: true,
          conversationContext: { userEmotion: 'neutral' }
        });
        
        gather.say({
          voice: voiceProfile.voiceSettings.voice || 'alice'
        }, greetingSSML);
      } else {
        gather.say({
          voice: 'alice'
        }, 'Hello! I\'m your AI assistant. How can I help you today?');
      }

      // Fallback if no input received
      twiml.say({
        voice: 'alice'
      }, 'I didn\'t hear anything. Please try calling again.');

      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling incoming call:', error);
      
      const twiml = new VoiceResponse();
      twiml.say({
        voice: 'alice'
      }, 'I\'m sorry, there was an error processing your call. Please try again later.');
      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());
    }
  }

  async handleGatherInput(req, res) {
    try {
      const { SpeechResult, Confidence, CallSid, RecordingUrl } = req.body;
      const { sessionId } = req.query;

      logger.info('Speech input received', { 
        sessionId, 
        CallSid, 
        SpeechResult, 
        Confidence,
        RecordingUrl
      });

      if (!sessionId) {
        throw new Error('Missing session ID');
      }

      // Get session and voice profile
      const session = await sessionService.getSession(sessionId);
      if (!session) {
        throw new Error('Session not found');
      }

      const voiceProfile = await voiceProfileService.getDefaultProfile();
      const confidence = parseFloat(Confidence) || 0;

      // Enhanced speech processing if recording URL is available
      let enhancedResult = null;
      if (RecordingUrl && process.env.ENABLE_ADVANCED_STT === 'true') {
        try {
          enhancedResult = await speechProcessingService.processIncomingSpeech(RecordingUrl, {
            language: 'en-US',
            enhancedSTT: true
          });
          
          // Use enhanced result if it's better than Twilio's
          if (enhancedResult.transcription.confidence > confidence) {
            logger.info('Using enhanced transcription', {
              original: { text: SpeechResult, confidence },
              enhanced: { 
                text: enhancedResult.transcription.text, 
                confidence: enhancedResult.transcription.confidence 
              }
            });
          }
        } catch (error) {
          logger.warn('Enhanced speech processing failed, using Twilio result:', error);
        }
      }

      // Use best available transcription
      const finalTranscription = enhancedResult && 
        enhancedResult.transcription.confidence > confidence
        ? enhancedResult.transcription
        : { text: SpeechResult, confidence, provider: 'twilio' };

      // Get conversation context
      const conversationContext = await conversationContextService.getConversationContext(sessionId);
      
      if (!conversationContext) {
        throw new Error('Conversation context not found');
      }

      // Process conversation turn through AI flow
      const flowResult = await conversationFlowService.processConversationTurn(
        sessionId,
        finalTranscription.text,
        conversationContext
      );

      // Add conversation turn to memory
      await conversationContextService.addConversationTurn(
        sessionId,
        finalTranscription.text,
        flowResult.response.text,
        {
          intent: flowResult.intent,
          confidence: finalTranscription.confidence,
          processingTime: flowResult.processingTime,
          userEmotion: conversationContext.emotionalContext?.userEmotion || 'neutral'
        }
      );

      // Handle different response types from AI flow
      const twiml = new VoiceResponse();

      if (flowResult.response.shouldEndCall) {
        // End call scenario
        const endResponse = await this.generateVoiceResponse(
          flowResult.response.text, 
          voiceProfile, 
          { isClosing: true, sessionId }
        );
        
        this.addResponseToTwiML(twiml, endResponse);
        twiml.hangup();
        
        // Record interaction and analyze quality
        await this.finalizeConversation(sessionId, conversationContext, flowResult);
        
        res.type('text/xml');
        return res.send(twiml.toString());
      }

      if (flowResult.response.requiresTransfer) {
        // Transfer scenario
        const transferResponse = await this.generateVoiceResponse(
          flowResult.response.text, 
          voiceProfile, 
          { isTransfer: true, sessionId }
        );
        
        this.addResponseToTwiML(twiml, transferResponse);
        // Note: In production, add actual transfer logic here
        twiml.hangup();
        
        await this.finalizeConversation(sessionId, conversationContext, flowResult);
        
        res.type('text/xml');
        return res.send(twiml.toString());
      }

      // Continue conversation - generate enhanced response
      const voiceResponse = await this.generateVoiceResponse(
        flowResult.response.text, 
        voiceProfile, 
        {
          conversationContext,
          sessionId,
          userEmotion: conversationContext.emotionalContext?.userEmotion || 'neutral'
        }
      );

      const gather = twiml.gather({
        input: 'speech',
        speechTimeout: 'auto',
        speechModel: 'phone_call',
        enhanced: true,
        action: `/webhooks/twilio/voice/gather?sessionId=${sessionId}`,
        method: 'POST'
      });

      this.addResponseToTwiML(gather, voiceResponse);

      // Fallback - use cached closing phrase
      const fallback = await responseCacheService.getCommonPhrase('closing_thanks');
      const fallbackResponse = await this.generateVoiceResponse(
        fallback?.text || 'Thank you for calling. Goodbye!', 
        voiceProfile, 
        { isClosing: true }
      );
      
      this.addResponseToTwiML(twiml, fallbackResponse);
      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());

    } catch (error) {
      logger.error('Error handling gather input:', error);
      
      const twiml = new VoiceResponse();
      twiml.say({ voice: 'alice' }, 'I\'m sorry, there was an error. Please try again.');
      twiml.hangup();

      res.type('text/xml');
      res.send(twiml.toString());
    }
  }

  async handleCallStatus(req, res) {
    try {
      const { CallSid, CallStatus, Direction, From, To } = req.body;
      
      logger.info('Call status update', { CallSid, CallStatus, Direction, From, To });

      // Update call status in database
      await callService.updateCallStatus(CallSid, CallStatus);

      // If call ended, cleanup session
      if (['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(CallStatus)) {
        // Find and end session associated with this call
        const activeSessions = await sessionService.getActiveSessions();
        const session = activeSessions.find(s => s.callSid === CallSid);
        
        if (session) {
          await sessionService.endSession(session.sessionId);
        }
      }

      res.status(200).send('OK');

    } catch (error) {
      logger.error('Error handling call status:', error);
      res.status(500).send('Error');
    }
  }

  async handleTranscription(req, res) {
    try {
      const { TranscriptionText, TranscriptionStatus, CallSid } = req.body;
      
      logger.info('Transcription received', { 
        CallSid, 
        TranscriptionStatus, 
        TranscriptionText 
      });

      // Store transcription data
      // This will be enhanced in Phase 2 with proper conversation turn tracking

      res.status(200).send('OK');

    } catch (error) {
      logger.error('Error handling transcription:', error);
      res.status(500).send('Error');
    }
  }

  async handleCallStatusUpdate(req, res) {
    try {
      const callData = req.body;
      logger.info('Call status update received', callData);

      // Update call record with final details
      await callService.updateCallWithFinalDetails(callData);

      res.status(200).send('OK');

    } catch (error) {
      logger.error('Error handling call status update:', error);
      res.status(500).send('Error');
    }
  }

  // Helper Methods for Enhanced Speech Processing

  async generateVoiceResponse(text, voiceProfile, options = {}) {
    try {
      // Check cache first
      const cached = await responseCacheService.getCachedResponse(text, {
        voiceProfile: voiceProfile?.name,
        emotion: options.conversationContext?.emotion
      });

      if (cached) {
        return {
          text: cached.text,
          cached: true,
          voiceSettings: voiceProfile?.voiceSettings || { voice: 'alice' }
        };
      }

      // Generate with voice profile service
      if (voiceProfile && process.env.ENABLE_ENHANCED_TTS === 'true') {
        const result = await voiceProfileService.generateSpeechWithProfile(
          text, 
          voiceProfile.id, 
          {
            conversationContext: options.conversationContext,
            optimizeForPhone: true,
            ...options
          }
        );

        // Cache the result for future use
        await responseCacheService.cacheConversationResponse(
          text, 
          { sessionId: options.sessionId, ...options.conversationContext }
        );

        return result;
      }

      // Fallback to basic processing
      const ssml = ssmlService.createConversationalSSML(
        text, 
        options.conversationContext || {}
      );

      return {
        text: ssml,
        cached: false,
        voiceSettings: voiceProfile?.voiceSettings || { voice: 'alice' }
      };

    } catch (error) {
      logger.error('Error generating voice response:', error);
      
      // Return basic fallback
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

      if (voiceResponse.audioUrl && process.env.ENABLE_ENHANCED_TTS === 'true') {
        // Use generated audio file
        twimlElement.play(voiceResponse.audioUrl);
      } else {
        // Use text/SSML with voice settings
        const sayOptions = {
          voice: voiceSettings.voice || 'alice'
        };

        // Add additional voice parameters if available
        if (voiceSettings.rate) sayOptions.rate = voiceSettings.rate;
        if (voiceSettings.pitch) sayOptions.pitch = voiceSettings.pitch;
        if (voiceSettings.volume) sayOptions.volume = voiceSettings.volume;

        twimlElement.say(sayOptions, voiceResponse.text);
      }

    } catch (error) {
      logger.error('Error adding response to TwiML:', error);
      
      // Fallback to basic say
      twimlElement.say({ voice: 'alice' }, 
        typeof voiceResponse === 'string' ? voiceResponse : voiceResponse.text
      );
    }
  }

  async handleLowConfidenceInput(sessionId, originalInput, voiceProfile) {
    try {
      logger.info('Handling low confidence input', { sessionId, originalInput });

      // Get appropriate clarification phrase
      const clarificationPhrase = await responseCacheService.getCommonPhrase('clarify_repeat');
      
      // Generate empathetic response
      const responseText = clarificationPhrase?.text || 
        'I want to make sure I understand you correctly. Could you please repeat that?';

      return await this.generateVoiceResponse(responseText, voiceProfile, {
        conversationContext: { 
          isError: true, 
          userEmotion: 'frustrated',
          requiresClarification: true 
        },
        sessionId
      });

    } catch (error) {
      logger.error('Error handling low confidence input:', error);
      return {
        text: 'Could you please repeat that?',
        voiceSettings: { voice: 'alice' }
      };
    }
  }

  async finalizeConversation(sessionId, conversationContext, flowResult) {
    try {
      logger.info('Finalizing conversation', { sessionId });

      // Record interaction in conversation memory
      const interactionData = {
        sessionId,
        duration: conversationContext.duration || 0,
        turnCount: conversationContext.conversationHistory?.length || 0,
        intent: flowResult.intent || 'general',
        outcome: flowResult.response.shouldEndCall ? 'completed' : 
                 flowResult.response.requiresTransfer ? 'transferred' : 'ongoing',
        
        // Quality metrics
        averageConfidence: this.calculateAverageConfidence(conversationContext.conversationHistory),
        speechQuality: 'good', // Could be derived from enhanced STT results
        userSatisfaction: null, // Would be collected through post-call survey
        
        // Emotional context
        userEmotion: conversationContext.emotionalContext?.userEmotion || 'neutral',
        emotionalJourney: conversationContext.emotionalContext?.emotionalJourney || [],
        
        // Technical metrics
        transferRequired: flowResult.response.requiresTransfer || false,
        escalationLevel: flowResult.escalationLevel || 0,
        issuesResolved: flowResult.issuesResolved || 0,
        
        // Additional data
        topics: conversationContext.topics || [],
        functionsUsed: flowResult.functionsUsed || [],
        metadata: {
          endReason: flowResult.response.shouldEndCall ? 'natural_end' : 'transfer',
          processingTime: flowResult.processingTime,
          aiModel: 'gpt-4'
        }
      };

      // Record interaction
      if (conversationContext.phoneNumber) {
        await conversationMemoryService.recordInteraction(
          conversationContext.phoneNumber, 
          interactionData
        );
      }

      // Analyze conversation quality
      const conversationData = {
        sessionId,
        conversationHistory: conversationContext.conversationHistory,
        duration: conversationContext.duration,
        outcome: interactionData.outcome,
        userEmotion: interactionData.userEmotion,
        escalated: interactionData.transferRequired,
        functionsUsed: interactionData.functionsUsed,
        context: conversationContext,
        serviceErrors: conversationContext.serviceErrors || 0
      };

      const qualityAnalysis = await conversationQualityService.analyzeConversationQuality(conversationData);
      
      logger.info('Conversation finalized', {
        sessionId,
        outcome: interactionData.outcome,
        qualityScore: qualityAnalysis.overallScore,
        qualityLevel: qualityAnalysis.qualityLevel
      });

      return {
        interactionRecorded: true,
        qualityAnalyzed: true,
        qualityScore: qualityAnalysis.overallScore,
        recommendations: qualityAnalysis.suggestions
      };

    } catch (error) {
      logger.error('Error finalizing conversation:', error);
      return {
        interactionRecorded: false,
        qualityAnalyzed: false,
        error: error.message
      };
    }
  }

  calculateAverageConfidence(conversationHistory = []) {
    if (conversationHistory.length === 0) return 0;
    
    const confidenceScores = conversationHistory
      .filter(turn => turn.confidence !== undefined)
      .map(turn => turn.confidence);
    
    if (confidenceScores.length === 0) return 0;
    
    return confidenceScores.reduce((sum, conf) => sum + conf, 0) / confidenceScores.length;
  }
}

module.exports = new TwilioController();