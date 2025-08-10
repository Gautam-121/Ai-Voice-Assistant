const logger = require('../utils/logger');
const conversationContextService = require('./conversationContextService');
const aiConversationService = require('./aiConversationService');
const intentRoutingService = require('./intentRoutingService');

class ConversationFlowService {
  constructor() {
    this.flowStates = new Map();
    this.stateTransitions = new Map();
    this.stateHandlers = new Map();
    
    this.flowStats = {
      totalFlows: 0,
      completedFlows: 0,
      abandonedFlows: 0,
      averageFlowDuration: 0,
      stateTransitions: {},
      commonFlowPaths: {}
    };

    this.initializeFlowStates();
    this.initializeStateTransitions();
    this.initializeStateHandlers();
  }

  initializeFlowStates() {
    // Define conversation flow states
    const states = [
      'initialized',      // Call started, initial greeting
      'active',          // Normal conversation flow
      'information_gathering', // Collecting specific information
      'helping',         // Providing assistance
      'complaint_handling', // Handling complaints
      'appointment_scheduling', // Scheduling appointments
      'transferring',    // Transferring to human
      'urgent_handling', // Handling urgent requests
      'error_recovery',  // Recovering from errors
      'ending',          // Call ending
      'ended',           // Call completed
      'abandoned'        // Call abandoned/hung up
    ];

    states.forEach(state => {
      this.flowStates.set(state, {
        name: state,
        allowedTransitions: [],
        requiredContext: [],
        timeout: null,
        actions: []
      });
    });

    logger.info('Flow states initialized');
  }

  initializeStateTransitions() {
    // Define allowed state transitions
    const transitions = {
      'initialized': ['active', 'transferring', 'ended'],
      'active': ['information_gathering', 'helping', 'complaint_handling', 'appointment_scheduling', 'transferring', 'urgent_handling', 'ending', 'abandoned'],
      'information_gathering': ['active', 'helping', 'transferring', 'ending'],
      'helping': ['active', 'transferring', 'ending'],
      'complaint_handling': ['active', 'transferring', 'ending'],
      'appointment_scheduling': ['active', 'transferring', 'ending'],
      'transferring': ['ended'],
      'urgent_handling': ['transferring', 'ended'],
      'error_recovery': ['active', 'transferring', 'ended'],
      'ending': ['ended'],
      'ended': [],
      'abandoned': []
    };

    for (const [state, allowedTransitions] of Object.entries(transitions)) {
      if (this.flowStates.has(state)) {
        this.flowStates.get(state).allowedTransitions = allowedTransitions;
      }
    }

    logger.info('State transitions initialized');
  }

  initializeStateHandlers() {
    // Register state-specific handlers
    this.stateHandlers.set('initialized', this.handleInitializedState.bind(this));
    this.stateHandlers.set('active', this.handleActiveState.bind(this));
    this.stateHandlers.set('information_gathering', this.handleInformationGatheringState.bind(this));
    this.stateHandlers.set('helping', this.handleHelpingState.bind(this));
    this.stateHandlers.set('complaint_handling', this.handleComplaintHandlingState.bind(this));
    this.stateHandlers.set('appointment_scheduling', this.handleAppointmentSchedulingState.bind(this));
    this.stateHandlers.set('transferring', this.handleTransferringState.bind(this));
    this.stateHandlers.set('urgent_handling', this.handleUrgentHandlingState.bind(this));
    this.stateHandlers.set('error_recovery', this.handleErrorRecoveryState.bind(this));
    this.stateHandlers.set('ending', this.handleEndingState.bind(this));

    logger.info('State handlers initialized');
  }

  async processConversationTurn(sessionId, userInput, conversationContext) {
    const startTime = Date.now();
    this.flowStats.totalFlows++;

    try {
      logger.info('Processing conversation turn', { 
        sessionId, 
        currentState: conversationContext?.conversationState || 'unknown',
        inputLength: userInput.length
      });

      // Get current state
      const currentState = conversationContext?.conversationState || 'initialized';
      
      // Route intent first
      const intentResult = await intentRoutingService.routeIntent(userInput, conversationContext, sessionId);
      
      // Process state-specific logic
      const stateResult = await this.processState(currentState, userInput, conversationContext, sessionId, intentResult);
      
      // Determine next state
      let nextState = await this.determineNextState(currentState, intentResult, stateResult, conversationContext);
      
      // Validate state transition
      if (!this.isValidTransition(currentState, nextState)) {
        logger.warn('Invalid state transition attempted', { 
          from: currentState, 
          to: nextState,
          sessionId 
        });
        // Force to safe state
        nextState = 'active';
      }

      // Execute state transition
      await this.executeStateTransition(sessionId, currentState, nextState, {
        userInput,
        intentResult,
        stateResult,
        conversationContext
      });

      // Generate final response
      const response = await this.generateStateResponse(nextState, intentResult, stateResult, conversationContext, sessionId);

      // Update flow statistics
      this.updateFlowStats(currentState, nextState, Date.now() - startTime);

      logger.info('Conversation turn processed', {
        sessionId,
        transition: `${currentState} -> ${nextState}`,
        intent: intentResult.intent,
        confidence: intentResult.confidence
      });

      return {
        response,
        currentState: nextState,
        intent: intentResult.intent,
        confidence: intentResult.confidence,
        stateTransition: `${currentState} -> ${nextState}`,
        processingTime: Date.now() - startTime,
        metadata: {
          ...stateResult,
          intentResult,
          timestamp: new Date().toISOString()
        }
      };

    } catch (error) {
      logger.error('Error processing conversation turn:', error);
      return await this.handleFlowError(error, sessionId, userInput, conversationContext);
    }
  }

  async processState(state, userInput, context, sessionId, intentResult) {
    try {
      const handler = this.stateHandlers.get(state);
      
      if (!handler) {
        logger.warn(`No handler found for state: ${state}`);
        return { action: 'continue', needsTransition: false };
      }

      const result = await handler({
        userInput,
        context,
        sessionId,
        intentResult,
        currentState: state
      });

      return result || { action: 'continue', needsTransition: false };

    } catch (error) {
      logger.error(`Error processing state ${state}:`, error);
      return { action: 'error', needsTransition: true, targetState: 'error_recovery' };
    }
  }

  async determineNextState(currentState, intentResult, stateResult, context) {
    // If state result explicitly requests a transition
    if (stateResult.targetState) {
      return stateResult.targetState;
    }

    // Intent-based state transitions
    switch (intentResult.intent) {
      case 'transfer':
        return 'transferring';
      case 'urgent':
        return 'urgent_handling';
      case 'goodbye':
        return 'ending';
      case 'complaint':
        return currentState === 'complaint_handling' ? currentState : 'complaint_handling';
      case 'appointment':
        return 'appointment_scheduling';
      case 'help':
        return 'helping';
      case 'information':
        return currentState === 'information_gathering' || currentState === 'helping' 
          ? currentState : 'information_gathering';
    }

    // Context-based transitions
    if (context?.metadata?.transferRequested) {
      return 'transferring';
    }

    if (context?.emotionalContext?.urgencyLevel === 'critical') {
      return 'urgent_handling';
    }

    // Default transitions based on current state
    switch (currentState) {
      case 'initialized':
        return 'active';
      case 'error_recovery':
        return intentResult.requiresTransfer ? 'transferring' : 'active';
      case 'ending':
        return 'ended';
      default:
        return stateResult.needsTransition ? 'active' : currentState;
    }
  }

  isValidTransition(fromState, toState) {
    const state = this.flowStates.get(fromState);
    return state && state.allowedTransitions.includes(toState);
  }

  async executeStateTransition(sessionId, fromState, toState, transitionData) {
    try {
      // Update conversation context with new state
      await conversationContextService.updateConversationContext(sessionId, {
        conversationState: toState,
        'conversationFlow.previousState': fromState,
        'conversationFlow.stateTransitionedAt': new Date().toISOString(),
        'conversationFlow.stateTransitionReason': transitionData.intentResult?.intent || 'flow_logic'
      });

      // Execute state-specific transition logic
      await this.executeStateTransitionActions(sessionId, fromState, toState, transitionData);

      // Update statistics
      const transitionKey = `${fromState}->${toState}`;
      this.flowStats.stateTransitions[transitionKey] = 
        (this.flowStats.stateTransitions[transitionKey] || 0) + 1;

      logger.debug('State transition executed', { sessionId, fromState, toState });

    } catch (error) {
      logger.error('Error executing state transition:', error);
      throw error;
    }
  }

  async executeStateTransitionActions(sessionId, fromState, toState, transitionData) {
    // Define actions to take on specific transitions
    const transitionActions = {
      'active->transferring': async () => {
        await conversationContextService.updateConversationContext(sessionId, {
          'metadata.transferInitiated': true,
          'metadata.transferReason': transitionData.intentResult?.intent
        });
      },
      'complaint_handling->transferring': async () => {
        await conversationContextService.updateConversationContext(sessionId, {
          'metadata.escalationLevel': 2,
          'metadata.complaintEscalated': true
        });
      },
      'active->ending': async () => {
        await conversationContextService.updateConversationContext(sessionId, {
          'conversationFlow.conversationGoal': 'completed',
          'metadata.callEndReason': 'user_request'
        });
      }
    };

    const actionKey = `${fromState}->${toState}`;
    const action = transitionActions[actionKey];
    
    if (action) {
      await action();
    }
  }

  async generateStateResponse(state, intentResult, stateResult, context, sessionId) {
    try {
      // Use intent routing response as base
      let response = intentResult.text;

      // Enhance response based on current state
      switch (state) {
        case 'transferring':
          response = this.enhanceTransferResponse(response, context);
          break;
        case 'urgent_handling':
          response = this.enhanceUrgentResponse(response, context);
          break;
        case 'complaint_handling':
          response = this.enhanceComplaintResponse(response, context);
          break;
        case 'ending':
          response = this.enhanceEndingResponse(response, context);
          break;
      }

      // Use AI service for complex responses if available
      if (state === 'active' && intentResult.intent === 'general') {
        try {
          const aiResponse = await aiConversationService.generateResponse(
            context.conversationHistory?.[context.conversationHistory.length - 1]?.userMessage || '',
            {
              conversationHistory: context.conversationHistory,
              userEmotion: context.emotionalContext?.userEmotion,
              isFirstCall: context.userInfo?.isFirstTimeUser,
              intent: intentResult.intent,
              userId: context.userInfo?.phoneNumber
            }
          );
          
          if (aiResponse && aiResponse.confidence > 0.7) {
            response = aiResponse.response;
          }
        } catch (aiError) {
          logger.warn('AI response generation failed, using fallback:', aiError);
        }
      }

      return {
        text: response,
        state,
        action: intentResult.action || 'continue',
        requiresTransfer: intentResult.requiresTransfer || false,
        shouldEndCall: intentResult.shouldEndCall || false,
        priority: intentResult.priority || 'normal',
        emotionalContext: intentResult.emotionalContext || { tone: 'neutral', urgency: 'medium' }
      };

    } catch (error) {
      logger.error('Error generating state response:', error);
      return {
        text: 'I want to help you. Let me connect you with someone who can assist you better.',
        state: 'error_recovery',
        action: 'transfer',
        requiresTransfer: true
      };
    }
  }

  // State Handlers

  async handleInitializedState({ userInput, context, sessionId, intentResult }) {
    return {
      action: 'greet_and_continue',
      needsTransition: true,
      targetState: 'active'
    };
  }

  async handleActiveState({ userInput, context, sessionId, intentResult }) {
    // Normal conversation flow - let intent routing handle the logic
    return {
      action: intentResult.action || 'continue',
      needsTransition: intentResult.requiresTransfer || intentResult.shouldEndCall,
      targetState: intentResult.requiresTransfer ? 'transferring' : 
                   intentResult.shouldEndCall ? 'ending' : null
    };
  }

  async handleInformationGatheringState({ userInput, context, sessionId, intentResult }) {
    // Continue gathering information unless transfer is requested
    return {
      action: 'gather_more_info',
      needsTransition: intentResult.requiresTransfer,
      targetState: intentResult.requiresTransfer ? 'transferring' : null
    };
  }

  async handleHelpingState({ userInput, context, sessionId, intentResult }) {
    // Provide help and check if issue is resolved
    const turnCount = context.turnCount || 0;
    
    if (turnCount > 5 && !intentResult.shouldEndCall) {
      // If helping for too long, offer transfer
      return {
        action: 'offer_transfer',
        needsTransition: true,
        targetState: 'transferring'
      };
    }

    return {
      action: 'continue_helping',
      needsTransition: intentResult.requiresTransfer || intentResult.shouldEndCall
    };
  }

  async handleComplaintHandlingState({ userInput, context, sessionId, intentResult }) {
    // Handle complaints with empathy and escalation if needed
    const escalationLevel = context.metadata?.escalationLevel || 0;
    
    if (escalationLevel > 1 || intentResult.requiresTransfer) {
      return {
        action: 'escalate_complaint',
        needsTransition: true,
        targetState: 'transferring'
      };
    }

    return {
      action: 'address_complaint',
      needsTransition: false
    };
  }

  async handleAppointmentSchedulingState({ userInput, context, sessionId, intentResult }) {
    // Appointment scheduling always requires transfer to scheduling system
    return {
      action: 'transfer_to_scheduling',
      needsTransition: true,
      targetState: 'transferring'
    };
  }

  async handleTransferringState({ userInput, context, sessionId, intentResult }) {
    // In transfer state - prepare for call handoff
    return {
      action: 'complete_transfer',
      needsTransition: true,
      targetState: 'ended'
    };
  }

  async handleUrgentHandlingState({ userInput, context, sessionId, intentResult }) {
    // Urgent requests always get immediate transfer
    return {
      action: 'immediate_transfer',
      needsTransition: true,
      targetState: 'transferring'
    };
  }

  async handleErrorRecoveryState({ userInput, context, sessionId, intentResult }) {
    // Try to recover from error or transfer
    return {
      action: 'recover_or_transfer',
      needsTransition: true,
      targetState: intentResult.requiresTransfer ? 'transferring' : 'active'
    };
  }

  async handleEndingState({ userInput, context, sessionId, intentResult }) {
    // Call is ending - finalize
    return {
      action: 'finalize_call',
      needsTransition: true,
      targetState: 'ended'
    };
  }

  // Response Enhancement Methods

  enhanceTransferResponse(response, context) {
    const transferReason = context.metadata?.transferReason || 'assistance';
    return `${response} I'm transferring you now for ${transferReason}.`;
  }

  enhanceUrgentResponse(response, context) {
    return `I understand this is urgent. ${response}`;
  }

  enhanceComplaintResponse(response, context) {
    const escalationLevel = context.metadata?.escalationLevel || 0;
    if (escalationLevel > 1) {
      return `${response} I'm escalating this to ensure you get the best resolution.`;
    }
    return response;
  }

  enhanceEndingResponse(response, context) {
    const duration = this.calculateCallDuration(context.createdAt);
    if (duration > 300) { // 5 minutes
      return `${response} Thank you for your patience during our conversation.`;
    }
    return response;
  }

  calculateCallDuration(startTime) {
    return Math.floor((new Date() - new Date(startTime)) / 1000);
  }

  async handleFlowError(error, sessionId, userInput, context) {
    logger.error('Flow error occurred:', error);
    
    try {
      // Force transition to error recovery state
      await conversationContextService.updateConversationContext(sessionId, {
        conversationState: 'error_recovery',
        'metadata.lastError': error.message,
        'metadata.errorTimestamp': new Date().toISOString()
      });

      return {
        response: {
          text: 'I apologize for the technical difficulty. Let me connect you with someone who can help.',
          state: 'error_recovery',
          action: 'transfer',
          requiresTransfer: true
        },
        currentState: 'error_recovery',
        error: error.message
      };

    } catch (recoveryError) {
      logger.error('Error in flow error handler:', recoveryError);
      return {
        response: {
          text: 'I need to transfer your call due to a technical issue.',
          state: 'error_recovery',
          action: 'transfer',
          requiresTransfer: true
        },
        currentState: 'error_recovery',
        error: error.message
      };
    }
  }

  updateFlowStats(fromState, toState, processingTime) {
    // Update processing time average
    const totalFlows = this.flowStats.totalFlows;
    const currentAverage = this.flowStats.averageFlowDuration;
    this.flowStats.averageFlowDuration = 
      ((currentAverage * (totalFlows - 1)) + processingTime) / totalFlows;

    // Track completion vs abandonment
    if (toState === 'ended') {
      this.flowStats.completedFlows++;
    } else if (toState === 'abandoned') {
      this.flowStats.abandonedFlows++;
    }
  }

  getFlowStats() {
    return {
      ...this.flowStats,
      completionRate: this.flowStats.totalFlows > 0 
        ? (this.flowStats.completedFlows / this.flowStats.totalFlows) * 100 
        : 0,
      abandonmentRate: this.flowStats.totalFlows > 0
        ? (this.flowStats.abandonedFlows / this.flowStats.totalFlows) * 100
        : 0,
      timestamp: new Date().toISOString()
    };
  }

  resetStats() {
    this.flowStats = {
      totalFlows: 0,
      completedFlows: 0,
      abandonedFlows: 0,
      averageFlowDuration: 0,
      stateTransitions: {},
      commonFlowPaths: {}
    };
    logger.info('Conversation flow stats reset');
  }
}

module.exports = new ConversationFlowService();