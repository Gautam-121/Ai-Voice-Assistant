const logger = require('../utils/logger');
const conversationContextService = require('./conversationContextService');
const responseCacheService = require('./responseCacheService');

class IntentRoutingService {
  constructor() {
    this.intentHandlers = new Map();
    this.middlewares = [];
    this.fallbackHandler = null;
    
    this.routingStats = {
      totalRoutings: 0,
      successfulRoutings: 0,
      failedRoutings: 0,
      intentCounts: {},
      averageProcessingTime: 0
    };

    this.initializeDefaultHandlers();
  }

  initializeDefaultHandlers() {
    // Register default intent handlers
    this.registerIntentHandler('greeting', this.handleGreeting.bind(this));
    this.registerIntentHandler('help', this.handleHelp.bind(this));
    this.registerIntentHandler('information', this.handleInformation.bind(this));
    this.registerIntentHandler('complaint', this.handleComplaint.bind(this));
    this.registerIntentHandler('appointment', this.handleAppointment.bind(this));
    this.registerIntentHandler('transfer', this.handleTransfer.bind(this));
    this.registerIntentHandler('goodbye', this.handleGoodbye.bind(this));
    this.registerIntentHandler('urgent', this.handleUrgent.bind(this));
    
    // Set fallback handler
    this.fallbackHandler = this.handleGeneral.bind(this);
    
    logger.info('Default intent handlers initialized');
  }

  registerIntentHandler(intent, handler) {
    if (typeof handler !== 'function') {
      throw new Error('Handler must be a function');
    }
    
    this.intentHandlers.set(intent, handler);
    logger.debug(`Intent handler registered: ${intent}`);
  }

  registerMiddleware(middleware) {
    if (typeof middleware !== 'function') {
      throw new Error('Middleware must be a function');
    }
    
    this.middlewares.push(middleware);
    logger.debug('Middleware registered');
  }

  async routeIntent(userInput, conversationContext, sessionId) {
    const startTime = Date.now();
    this.routingStats.totalRoutings++;

    try {
      logger.info('Routing intent', { 
        sessionId, 
        input: userInput.substring(0, 50) 
      });

      // Detect intent
      const intentResult = await conversationContextService.detectIntent(userInput, conversationContext);
      const { intent, confidence, entities } = intentResult;

      // Update intent statistics
      this.routingStats.intentCounts[intent] = (this.routingStats.intentCounts[intent] || 0) + 1;

      // Execute middlewares
      const middlewareContext = {
        userInput,
        conversationContext,
        sessionId,
        intent,
        confidence,
        entities,
        timestamp: new Date().toISOString()
      };

      for (const middleware of this.middlewares) {
        try {
          await middleware(middlewareContext);
        } catch (error) {
          logger.error('Middleware execution failed:', error);
        }
      }

      // Get appropriate handler
      const handler = this.intentHandlers.get(intent) || this.fallbackHandler;
      
      if (!handler) {
        throw new Error(`No handler found for intent: ${intent}`);
      }

      // Execute handler
      const response = await handler({
        userInput,
        conversationContext,
        sessionId,
        intent,
        confidence,
        entities,
        intentResult
      });

      // Update context with intent information
      await conversationContextService.updateConversationContext(sessionId, {
        currentIntent: intent,
        'conversationFlow.lastUserIntent': intent,
        'metadata.lastIntentConfidence': confidence
      });

      const processingTime = Date.now() - startTime;
      this.updateAverageProcessingTime(processingTime);
      this.routingStats.successfulRoutings++;

      logger.info('Intent routed successfully', {
        sessionId,
        intent,
        confidence,
        processingTime,
        responseLength: response.text?.length || 0
      });

      return {
        ...response,
        intent,
        confidence,
        entities,
        processingTime,
        routedAt: new Date().toISOString()
      };

    } catch (error) {
      this.routingStats.failedRoutings++;
      logger.error('Intent routing failed:', error);
      
      // Return fallback response
      return await this.handleError(error, userInput, conversationContext, sessionId);
    }
  }

  // Intent Handlers

  async handleGreeting(context) {
    const { conversationContext, sessionId, entities } = context;
    
    try {
      // Check if this is a first-time user
      const isFirstTime = conversationContext?.userInfo?.isFirstTimeUser;
      const userName = entities.name || conversationContext?.userInfo?.name;
      
      let greetingKey = 'greeting_hello';
      
      // Time-based greetings
      const hour = new Date().getHours();
      if (hour < 12) {
        greetingKey = 'greeting_good_morning';
      } else if (hour < 17) {
        greetingKey = 'greeting_good_afternoon';
      } else {
        greetingKey = 'greeting_good_evening';
      }

      const greeting = await responseCacheService.getCommonPhrase(greetingKey);
      let responseText = greeting?.text || 'Hello! How can I help you today?';

      // Personalize if name is available
      if (userName) {
        responseText = `Hello ${userName}! How can I help you today?`;
        
        // Update context with user name
        await conversationContextService.updateConversationContext(sessionId, {
          'userInfo.name': userName
        });
      }

      // Add first-time user guidance
      if (isFirstTime) {
        responseText += ' I can help you with information, support, and connecting you with the right resources.';
      }

      return {
        text: responseText,
        action: 'continue',
        nextExpectedIntent: 'information',
        conversationState: 'active',
        emotionalContext: { tone: 'friendly', urgency: 'low' }
      };

    } catch (error) {
      logger.error('Error handling greeting:', error);
      return this.getErrorResponse('greeting');
    }
  }

  async handleHelp(context) {
    const { userInput, conversationContext, sessionId } = context;
    
    try {
      // Analyze what kind of help is needed
      const helpType = this.categorizeHelpRequest(userInput);
      
      let responseText;
      let nextAction = 'continue';

      switch (helpType) {
        case 'technical':
          responseText = 'I can help you with technical issues. Can you tell me more about the specific problem you\'re experiencing?';
          break;
        case 'account':
          responseText = 'I\'m here to help with your account. What account-related question can I assist you with?';
          break;
        case 'general':
          responseText = 'I\'m here to help! I can assist with information, support, and connecting you with resources. What specifically do you need help with?';
          break;
        default:
          responseText = 'I want to help you. Can you tell me more about what you need assistance with?';
      }

      // Update conversation flow
      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'help',
        'conversationFlow.conversationGoal': 'provide_assistance',
        'emotionalContext.userEmotion': 'seeking_help'
      });

      return {
        text: responseText,
        action: nextAction,
        nextExpectedIntent: 'information',
        conversationState: 'helping',
        emotionalContext: { tone: 'supportive', urgency: 'medium' }
      };

    } catch (error) {
      logger.error('Error handling help request:', error);
      return this.getErrorResponse('help');
    }
  }

  async handleInformation(context) {
    const { userInput, conversationContext, sessionId } = context;
    
    try {
      // This would typically integrate with knowledge base or external APIs
      // For now, provide a helpful response that acknowledges the request
      
      const responseText = 'I understand you\'re looking for information. While I\'m still learning, I can help connect you with someone who has the specific details you need. What information are you looking for?';

      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'information_gathering',
        'conversationFlow.waitingForInput': true
      });

      return {
        text: responseText,
        action: 'gather_info',
        nextExpectedIntent: 'information',
        conversationState: 'information_gathering',
        emotionalContext: { tone: 'helpful', urgency: 'medium' }
      };

    } catch (error) {
      logger.error('Error handling information request:', error);
      return this.getErrorResponse('information');
    }
  }

  async handleComplaint(context) {
    const { userInput, conversationContext, sessionId } = context;
    
    try {
      const apology = await responseCacheService.getCommonPhrase('apology_general');
      const responseText = apology?.text || 'I\'m sorry to hear about your concern. I want to help resolve this for you. Can you tell me more about what happened?';

      // Update emotional context and escalation
      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'complaint_resolution',
        'conversationFlow.conversationGoal': 'resolve_complaint',
        'emotionalContext.userEmotion': 'frustrated',
        'emotionalContext.urgencyLevel': 'high',
        'metadata.escalationLevel': 1
      });

      return {
        text: responseText,
        action: 'empathize_and_gather',
        nextExpectedIntent: 'information',
        conversationState: 'complaint_handling',
        emotionalContext: { tone: 'empathetic', urgency: 'high' },
        requiresEscalation: true
      };

    } catch (error) {
      logger.error('Error handling complaint:', error);
      return this.getErrorResponse('complaint');
    }
  }

  async handleAppointment(context) {
    const { userInput, conversationContext, sessionId, entities } = context;
    
    try {
      // Extract time/date entities if present
      const timeEntities = entities.times || [];
      const dateEntities = entities.dates || [];
      
      let responseText = 'I can help you with scheduling. ';
      
      if (timeEntities.length > 0 || dateEntities.length > 0) {
        responseText += `I see you mentioned ${timeEntities.join(', ')} ${dateEntities.join(', ')}. `;
      }
      
      responseText += 'Let me connect you with someone who can check availability and book your appointment.';

      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'appointment_scheduling',
        'conversationFlow.conversationGoal': 'schedule_appointment',
        'conversationFlow.pendingActions': ['transfer_to_scheduling']
      });

      return {
        text: responseText,
        action: 'transfer',
        nextExpectedIntent: 'transfer',
        conversationState: 'appointment_scheduling',
        emotionalContext: { tone: 'helpful', urgency: 'medium' },
        requiresTransfer: true,
        transferType: 'scheduling'
      };

    } catch (error) {
      logger.error('Error handling appointment request:', error);
      return this.getErrorResponse('appointment');
    }
  }

  async handleTransfer(context) {
    const { conversationContext, sessionId } = context;
    
    try {
      const transferPhrase = await responseCacheService.getCommonPhrase('transfer_human');
      const responseText = transferPhrase?.text || 'I\'ll connect you with a human agent right away. Please hold on while I transfer your call.';

      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'transfer',
        'conversationFlow.conversationGoal': 'transfer_to_human',
        'metadata.transferRequested': true,
        'metadata.escalationLevel': Math.max(conversationContext.metadata?.escalationLevel || 0, 2)
      });

      return {
        text: responseText,
        action: 'transfer',
        nextExpectedIntent: null,
        conversationState: 'transferring',
        emotionalContext: { tone: 'professional', urgency: 'high' },
        requiresTransfer: true,
        transferType: 'human_agent'
      };

    } catch (error) {
      logger.error('Error handling transfer request:', error);
      return this.getErrorResponse('transfer');
    }
  }

  async handleGoodbye(context) {
    const { conversationContext, sessionId } = context;
    
    try {
      const goodbye = await responseCacheService.getCommonPhrase('closing_goodbye');
      const responseText = goodbye?.text || 'Thank you for calling. Have a wonderful day!';

      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'closing',
        'conversationFlow.conversationGoal': 'complete_call',
        conversationState: 'ending'
      });

      return {
        text: responseText,
        action: 'end_call',
        nextExpectedIntent: null,
        conversationState: 'ended',
        emotionalContext: { tone: 'friendly', urgency: 'low' },
        shouldEndCall: true
      };

    } catch (error) {
      logger.error('Error handling goodbye:', error);
      return this.getErrorResponse('goodbye');
    }
  }

  async handleUrgent(context) {
    const { userInput, conversationContext, sessionId } = context;
    
    try {
      const responseText = 'I understand this is urgent. Let me connect you with someone immediately who can provide the help you need right away.';

      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'urgent_assistance',
        'conversationFlow.conversationGoal': 'immediate_assistance',
        'emotionalContext.urgencyLevel': 'critical',
        'metadata.escalationLevel': 3,
        'metadata.priority': 'urgent'
      });

      return {
        text: responseText,
        action: 'urgent_transfer',
        nextExpectedIntent: null,
        conversationState: 'urgent_handling',
        emotionalContext: { tone: 'urgent', urgency: 'critical' },
        requiresTransfer: true,
        transferType: 'urgent_support',
        priority: 'urgent'
      };

    } catch (error) {
      logger.error('Error handling urgent request:', error);
      return this.getErrorResponse('urgent');
    }
  }

  async handleGeneral(context) {
    const { userInput, conversationContext, sessionId } = context;
    
    try {
      // This will typically be enhanced with AI conversation service
      const responseText = 'I understand. Let me help you with that. Can you provide a bit more detail about what you need?';

      await conversationContextService.updateConversationContext(sessionId, {
        'conversationFlow.currentTopic': 'general_inquiry',
        'conversationFlow.waitingForInput': true
      });

      return {
        text: responseText,
        action: 'continue',
        nextExpectedIntent: 'information',
        conversationState: 'active',
        emotionalContext: { tone: 'neutral', urgency: 'medium' }
      };

    } catch (error) {
      logger.error('Error handling general request:', error);
      return this.getErrorResponse('general');
    }
  }

  async handleError(error, userInput, conversationContext, sessionId) {
    logger.error('Handling routing error:', error);
    
    try {
      const errorResponse = await responseCacheService.getCommonPhrase('apology_technical');
      const responseText = errorResponse?.text || 'I apologize, I\'m having some technical difficulties. Let me connect you with someone who can help.';

      return {
        text: responseText,
        action: 'error_recovery',
        nextExpectedIntent: 'help',
        conversationState: 'error_recovery',
        emotionalContext: { tone: 'apologetic', urgency: 'medium' },
        error: error.message,
        requiresTransfer: true
      };

    } catch (fallbackError) {
      logger.error('Error in error handler:', fallbackError);
      return {
        text: 'I apologize for the technical difficulty. Please hold while I connect you with someone who can assist you.',
        action: 'transfer',
        conversationState: 'error',
        requiresTransfer: true
      };
    }
  }

  getErrorResponse(intent) {
    return {
      text: 'I want to help you, but I\'m having some difficulty right now. Let me connect you with someone who can assist you better.',
      action: 'transfer',
      conversationState: 'error_recovery',
      requiresTransfer: true,
      originalIntent: intent
    };
  }

  categorizeHelpRequest(input) {
    const technical = ['password', 'login', 'error', 'not working', 'broken', 'technical', 'bug'];
    const account = ['account', 'billing', 'payment', 'subscription', 'profile'];
    
    const inputLower = input.toLowerCase();
    
    if (technical.some(word => inputLower.includes(word))) {
      return 'technical';
    }
    
    if (account.some(word => inputLower.includes(word))) {
      return 'account';
    }
    
    return 'general';
  }

  updateAverageProcessingTime(processingTime) {
    const totalRoutings = this.routingStats.totalRoutings;
    const currentAverage = this.routingStats.averageProcessingTime;
    
    this.routingStats.averageProcessingTime = 
      ((currentAverage * (totalRoutings - 1)) + processingTime) / totalRoutings;
  }

  getRoutingStats() {
    return {
      ...this.routingStats,
      successRate: this.routingStats.totalRoutings > 0 
        ? (this.routingStats.successfulRoutings / this.routingStats.totalRoutings) * 100 
        : 0,
      timestamp: new Date().toISOString()
    };
  }

  getRegisteredIntents() {
    return Array.from(this.intentHandlers.keys());
  }

  resetStats() {
    this.routingStats = {
      totalRoutings: 0,
      successfulRoutings: 0,
      failedRoutings: 0,
      intentCounts: {},
      averageProcessingTime: 0
    };
    logger.info('Intent routing stats reset');
  }
}

module.exports = new IntentRoutingService();