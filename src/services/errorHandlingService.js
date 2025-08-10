const logger = require('../utils/logger');
const NodeCache = require('node-cache');

class ErrorHandlingService {
  constructor() {
    this.errorCache = new NodeCache({ stdTTL: 300 }); // 5 minutes cache for error patterns
    this.circuitBreakers = new Map();
    this.fallbackStrategies = new Map();
    this.errorStats = {
      totalErrors: 0,
      circuitBreakerTrips: 0,
      fallbacksActivated: 0,
      errorsByService: {},
      errorsByType: {}
    };

    this.initializeCircuitBreakers();
    this.initializeFallbackStrategies();
  }

  initializeCircuitBreakers() {
    // Circuit breaker configurations for external services
    const services = ['openai', 'deepgram', 'elevenlabs', 'twilio', 'database', 'redis'];
    
    services.forEach(service => {
      this.circuitBreakers.set(service, {
        state: 'CLOSED', // CLOSED, OPEN, HALF_OPEN
        failureCount: 0,
        failureThreshold: 5,
        timeoutThreshold: 10000, // 10 seconds
        recoveryTimeout: 60000, // 1 minute
        lastFailureTime: null,
        nextAttemptTime: null,
        requestCount: 0,
        successCount: 0
      });
    });

    logger.info('Circuit breakers initialized for services:', services);
  }

  initializeFallbackStrategies() {
    // Define fallback strategies for different scenarios
    this.fallbackStrategies.set('speech_recognition_failure', {
      fallback: async (context) => {
        return {
          text: '',
          confidence: 0,
          provider: 'fallback',
          message: "I'm sorry, I couldn't understand that clearly. Could you please repeat?"
        };
      }
    });

    this.fallbackStrategies.set('text_to_speech_failure', {
      fallback: async (context) => {
        return {
          text: context.originalText || "I want to help you. Let me transfer you to someone who can assist.",
          provider: 'twilio',
          ssml: `<speak>${context.originalText || "I want to help you. Let me transfer you to someone who can assist."}</speak>`
        };
      }
    });

    this.fallbackStrategies.set('ai_conversation_failure', {
      fallback: async (context) => {
        const responses = [
          "I understand what you're saying. Let me help you with that.",
          "I hear you. Can you tell me a bit more about what you need?",
          "I'm here to help. What specifically can I assist you with?",
          "Thank you for that information. How can I best help you today?"
        ];
        return {
          response: responses[Math.floor(Math.random() * responses.length)],
          confidence: 0.3,
          provider: 'fallback',
          requiresTransfer: context.criticalError
        };
      }
    });

    this.fallbackStrategies.set('database_failure', {
      fallback: async (context) => {
        logger.error('Database fallback activated', context);
        return {
          success: false,
          message: 'Service temporarily unavailable',
          fallbackAction: 'transfer'
        };
      }
    });

    this.fallbackStrategies.set('redis_failure', {
      fallback: async (context) => {
        logger.warn('Redis fallback activated, using in-memory session', context);
        return {
          success: true,
          useInMemory: true,
          message: 'Session will not persist'
        };
      }
    });

    logger.info('Fallback strategies initialized');
  }

  async executeWithCircuitBreaker(service, operation, context = {}) {
    const breaker = this.circuitBreakers.get(service);
    
    if (!breaker) {
      throw new Error(`No circuit breaker configured for service: ${service}`);
    }

    // Check if circuit breaker is open
    if (breaker.state === 'OPEN') {
      const now = Date.now();
      if (now < breaker.nextAttemptTime) {
        throw new CircuitBreakerOpenError(`Circuit breaker is OPEN for service: ${service}`);
      } else {
        // Transition to HALF_OPEN to try recovery
        breaker.state = 'HALF_OPEN';
        logger.info(`Circuit breaker transitioning to HALF_OPEN for service: ${service}`);
      }
    }

    const startTime = Date.now();
    breaker.requestCount++;

    try {
      // Execute the operation with timeout
      const result = await Promise.race([
        operation(),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Operation timeout')), breaker.timeoutThreshold)
        )
      ]);

      // Success - update circuit breaker state
      this.onSuccess(service, Date.now() - startTime);
      return result;

    } catch (error) {
      // Failure - update circuit breaker state
      this.onFailure(service, error, context);
      throw error;
    }
  }

  onSuccess(service, responseTime) {
    const breaker = this.circuitBreakers.get(service);
    breaker.successCount++;
    breaker.failureCount = 0; // Reset failure count on success

    if (breaker.state === 'HALF_OPEN') {
      // Recovery successful, close the circuit breaker
      breaker.state = 'CLOSED';
      logger.info(`Circuit breaker CLOSED for service: ${service} after successful recovery`);
    }

    logger.debug(`Service call successful: ${service}`, { responseTime });
  }

  onFailure(service, error, context) {
    const breaker = this.circuitBreakers.get(service);
    const now = Date.now();
    
    breaker.failureCount++;
    breaker.lastFailureTime = now;

    // Update error statistics
    this.errorStats.totalErrors++;
    this.errorStats.errorsByService[service] = (this.errorStats.errorsByService[service] || 0) + 1;
    this.errorStats.errorsByType[error.name] = (this.errorStats.errorsByType[error.name] || 0) + 1;

    // Check if we should open the circuit breaker
    if (breaker.failureCount >= breaker.failureThreshold) {
      breaker.state = 'OPEN';
      breaker.nextAttemptTime = now + breaker.recoveryTimeout;
      this.errorStats.circuitBreakerTrips++;
      
      logger.error(`Circuit breaker OPENED for service: ${service}`, {
        failureCount: breaker.failureCount,
        error: error.message,
        nextAttemptTime: new Date(breaker.nextAttemptTime).toISOString()
      });
    }

    logger.error(`Service call failed: ${service}`, { error: error.message, context });
  }

  async handleError(error, context = {}) {
    const { service, operation, sessionId, userInput } = context;
    
    logger.error('Error handled by ErrorHandlingService', {
      error: error.message,
      service,
      operation,
      sessionId,
      stack: error.stack
    });

    // Determine error type and appropriate fallback
    const errorType = this.classifyError(error, service);
    const fallbackStrategy = this.getFallbackStrategy(errorType, context);

    if (fallbackStrategy) {
      this.errorStats.fallbacksActivated++;
      
      try {
        const fallbackResult = await fallbackStrategy.fallback({
          ...context,
          originalError: error,
          errorType,
          timestamp: new Date().toISOString()
        });

        logger.info('Fallback strategy executed successfully', {
          errorType,
          service,
          operation,
          fallbackProvider: fallbackResult.provider || 'unknown'
        });

        return {
          ...fallbackResult,
          fallbackActivated: true,
          originalError: error.message
        };

      } catch (fallbackError) {
        logger.error('Fallback strategy failed', {
          errorType,
          fallbackError: fallbackError.message,
          originalError: error.message
        });
      }
    }

    // No suitable fallback found, return graceful error response
    return this.createGracefulErrorResponse(error, context);
  }

  classifyError(error, service) {
    const message = error.message.toLowerCase();

    if (service) {
      if (service === 'openai' || message.includes('openai')) {
        return 'ai_conversation_failure';
      }
      if (service === 'deepgram' || message.includes('deepgram')) {
        return 'speech_recognition_failure';
      }
      if (service === 'elevenlabs' || message.includes('elevenlabs')) {
        return 'text_to_speech_failure';
      }
      if (service === 'database' || message.includes('sequelize')) {
        return 'database_failure';
      }
      if (service === 'redis' || message.includes('redis')) {
        return 'redis_failure';
      }
    }

    // Classify by error patterns
    if (message.includes('timeout') || message.includes('econnreset')) {
      return 'network_timeout';
    }
    if (message.includes('rate limit') || message.includes('quota')) {
      return 'rate_limit_exceeded';
    }
    if (message.includes('unauthorized') || message.includes('authentication')) {
      return 'authentication_failure';
    }
    if (message.includes('not found') || error.code === 'ENOTFOUND') {
      return 'service_unavailable';
    }

    return 'unknown_error';
  }

  getFallbackStrategy(errorType, context) {
    const strategy = this.fallbackStrategies.get(errorType);
    if (strategy) return strategy;

    // Generic fallback strategies based on context
    if (context.operation === 'speech_processing') {
      return this.fallbackStrategies.get('speech_recognition_failure');
    }
    if (context.operation === 'ai_response') {
      return this.fallbackStrategies.get('ai_conversation_failure');
    }
    if (context.operation === 'database_query') {
      return this.fallbackStrategies.get('database_failure');
    }

    return null;
  }

  createGracefulErrorResponse(error, context) {
    return {
      success: false,
      error: 'Service temporarily unavailable',
      originalError: error.message,
      recommendation: 'transfer',
      message: "I'm experiencing a technical difficulty. Let me connect you with someone who can help.",
      context,
      timestamp: new Date().toISOString()
    };
  }

  getCircuitBreakerStatus(service) {
    const breaker = this.circuitBreakers.get(service);
    if (!breaker) return null;

    return {
      service,
      state: breaker.state,
      failureCount: breaker.failureCount,
      successCount: breaker.successCount,
      requestCount: breaker.requestCount,
      successRate: breaker.requestCount > 0 
        ? (breaker.successCount / breaker.requestCount) * 100 
        : 0,
      lastFailureTime: breaker.lastFailureTime,
      nextAttemptTime: breaker.nextAttemptTime
    };
  }

  getAllCircuitBreakerStatus() {
    const statuses = {};
    for (const [service] of this.circuitBreakers) {
      statuses[service] = this.getCircuitBreakerStatus(service);
    }
    return statuses;
  }

  getErrorStats() {
    return {
      ...this.errorStats,
      circuitBreakers: this.getAllCircuitBreakerStatus(),
      timestamp: new Date().toISOString()
    };
  }

  resetCircuitBreaker(service) {
    const breaker = this.circuitBreakers.get(service);
    if (breaker) {
      breaker.state = 'CLOSED';
      breaker.failureCount = 0;
      breaker.successCount = 0;
      breaker.requestCount = 0;
      breaker.lastFailureTime = null;
      breaker.nextAttemptTime = null;
      
      logger.info(`Circuit breaker manually reset for service: ${service}`);
      return true;
    }
    return false;
  }

  resetAllStats() {
    this.errorStats = {
      totalErrors: 0,
      circuitBreakerTrips: 0,
      fallbacksActivated: 0,
      errorsByService: {},
      errorsByType: {}
    };

    // Reset all circuit breakers
    for (const [service] of this.circuitBreakers) {
      this.resetCircuitBreaker(service);
    }

    logger.info('All error handling stats and circuit breakers reset');
  }
}

class CircuitBreakerOpenError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CircuitBreakerOpenError';
  }
}

module.exports = new ErrorHandlingService();