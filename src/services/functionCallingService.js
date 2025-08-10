const logger = require('../utils/logger');
const axios = require('axios');

class FunctionCallingService {
  constructor() {
    this.registeredFunctions = new Map();
    this.functionStats = {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      averageExecutionTime: 0,
      functionUsage: {}
    };

    this.initializeBuiltInFunctions();
  }

  initializeBuiltInFunctions() {
    // Register built-in functions
    this.registerFunction('get_current_time', {
      description: 'Get the current time and date',
      parameters: {
        type: 'object',
        properties: {
          timezone: {
            type: 'string',
            description: 'Timezone (optional, defaults to UTC)',
            default: 'UTC'
          }
        }
      },
      handler: this.getCurrentTime.bind(this)
    });

    this.registerFunction('get_weather', {
      description: 'Get current weather information for a location',
      parameters: {
        type: 'object',
        properties: {
          location: {
            type: 'string',
            description: 'City name or location',
            required: true
          }
        },
        required: ['location']
      },
      handler: this.getWeather.bind(this)
    });

    this.registerFunction('search_knowledge_base', {
      description: 'Search the company knowledge base for information',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query',
            required: true
          },
          category: {
            type: 'string',
            description: 'Knowledge base category (optional)'
          }
        },
        required: ['query']
      },
      handler: this.searchKnowledgeBase.bind(this)
    });

    this.registerFunction('create_support_ticket', {
      description: 'Create a support ticket for the user',
      parameters: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Ticket title',
            required: true
          },
          description: {
            type: 'string',
            description: 'Detailed description of the issue',
            required: true
          },
          priority: {
            type: 'string',
            description: 'Priority level: low, medium, high, urgent',
            enum: ['low', 'medium', 'high', 'urgent'],
            default: 'medium'
          },
          category: {
            type: 'string',
            description: 'Issue category'
          }
        },
        required: ['title', 'description']
      },
      handler: this.createSupportTicket.bind(this)
    });

    this.registerFunction('check_account_status', {
      description: 'Check user account status and information',
      parameters: {
        type: 'object',
        properties: {
          identifier: {
            type: 'string',
            description: 'Phone number, email, or account ID',
            required: true
          },
          info_type: {
            type: 'string',
            description: 'Type of information to retrieve',
            enum: ['status', 'billing', 'services', 'profile'],
            default: 'status'
          }
        },
        required: ['identifier']
      },
      handler: this.checkAccountStatus.bind(this)
    });

    this.registerFunction('schedule_callback', {
      description: 'Schedule a callback for the user',
      parameters: {
        type: 'object',
        properties: {
          phone_number: {
            type: 'string',
            description: 'Phone number to call back',
            required: true
          },
          preferred_time: {
            type: 'string',
            description: 'Preferred callback time (ISO format or natural language)',
            required: true
          },
          reason: {
            type: 'string',
            description: 'Reason for callback'
          }
        },
        required: ['phone_number', 'preferred_time']
      },
      handler: this.scheduleCallback.bind(this)
    });

    logger.info(`Initialized ${this.registeredFunctions.size} built-in functions`);
  }

  registerFunction(name, config) {
    if (!name || !config.handler || typeof config.handler !== 'function') {
      throw new Error('Function name and handler are required');
    }

    this.registeredFunctions.set(name, {
      name,
      description: config.description || '',
      parameters: config.parameters || {},
      handler: config.handler,
      enabled: config.enabled !== false,
      rateLimit: config.rateLimit || null,
      timeout: config.timeout || 10000, // 10 seconds default
      registeredAt: new Date().toISOString()
    });

    logger.info(`Function registered: ${name}`);
  }

  async callFunction(name, parameters = {}, context = {}) {
    const startTime = Date.now();
    this.functionStats.totalCalls++;

    try {
      const func = this.registeredFunctions.get(name);
      
      if (!func) {
        throw new Error(`Function '${name}' not found`);
      }

      if (!func.enabled) {
        throw new Error(`Function '${name}' is currently disabled`);
      }

      logger.info('Calling function', { name, parameters, context: context.sessionId });

      // Validate parameters
      const validatedParams = this.validateParameters(parameters, func.parameters);

      // Execute function with timeout
      const result = await this.executeWithTimeout(
        func.handler(validatedParams, context),
        func.timeout
      );

      const executionTime = Date.now() - startTime;
      
      // Update statistics
      this.functionStats.successfulCalls++;
      this.updateAverageExecutionTime(executionTime);
      this.functionStats.functionUsage[name] = (this.functionStats.functionUsage[name] || 0) + 1;

      logger.info('Function executed successfully', { 
        name, 
        executionTime,
        resultType: typeof result
      });

      return {
        success: true,
        result,
        functionName: name,
        executionTime,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.functionStats.failedCalls++;
      logger.error(`Function call failed: ${name}`, error);

      return {
        success: false,
        error: error.message,
        functionName: name,
        executionTime: Date.now() - startTime,
        timestamp: new Date().toISOString()
      };
    }
  }

  validateParameters(parameters, schema) {
    // Basic parameter validation
    if (!schema || !schema.properties) {
      return parameters;
    }

    const validated = {};
    const required = schema.required || [];

    // Check required parameters
    for (const requiredParam of required) {
      if (!(requiredParam in parameters)) {
        throw new Error(`Missing required parameter: ${requiredParam}`);
      }
    }

    // Validate and set parameters
    for (const [key, value] of Object.entries(parameters)) {
      const paramSchema = schema.properties[key];
      
      if (!paramSchema) {
        continue; // Skip unknown parameters
      }

      // Type validation
      if (paramSchema.type && typeof value !== paramSchema.type) {
        throw new Error(`Parameter '${key}' must be of type ${paramSchema.type}`);
      }

      // Enum validation
      if (paramSchema.enum && !paramSchema.enum.includes(value)) {
        throw new Error(`Parameter '${key}' must be one of: ${paramSchema.enum.join(', ')}`);
      }

      validated[key] = value;
    }

    // Set default values
    for (const [key, paramSchema] of Object.entries(schema.properties)) {
      if (!(key in validated) && 'default' in paramSchema) {
        validated[key] = paramSchema.default;
      }
    }

    return validated;
  }

  executeWithTimeout(promise, timeout) {
    return Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Function execution timeout')), timeout)
      )
    ]);
  }

  // Built-in Function Implementations

  async getCurrentTime(params, context) {
    const timezone = params.timezone || 'UTC';
    
    try {
      const now = new Date();
      const options = {
        timeZone: timezone,
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      };

      const formattedTime = now.toLocaleString('en-US', options);
      
      return {
        timestamp: now.toISOString(),
        formattedTime,
        timezone,
        dayOfWeek: now.toLocaleDateString('en-US', { weekday: 'long', timeZone: timezone })
      };

    } catch (error) {
      throw new Error(`Invalid timezone: ${timezone}`);
    }
  }

  async getWeather(params, context) {
    const { location } = params;
    
    // This would typically integrate with a weather API
    // For demo purposes, return mock data
    const weatherConditions = ['sunny', 'cloudy', 'rainy', 'partly cloudy'];
    const randomCondition = weatherConditions[Math.floor(Math.random() * weatherConditions.length)];
    const temperature = Math.floor(Math.random() * 30) + 10; // 10-40°C

    return {
      location,
      condition: randomCondition,
      temperature: `${temperature}°C`,
      humidity: `${Math.floor(Math.random() * 40) + 40}%`,
      lastUpdated: new Date().toISOString(),
      note: 'This is demo weather data. Integrate with real weather API for production.'
    };
  }

  async searchKnowledgeBase(params, context) {
    const { query, category } = params;
    
    // Mock knowledge base search
    const mockResults = [
      {
        title: 'Account Management Guide',
        content: 'Learn how to manage your account settings and preferences...',
        category: 'account',
        relevance: 0.9
      },
      {
        title: 'Troubleshooting Common Issues',
        content: 'Solutions for the most frequently reported technical problems...',
        category: 'technical',
        relevance: 0.8
      },
      {
        title: 'Billing and Payment Information',
        content: 'Everything you need to know about billing cycles and payment options...',
        category: 'billing',
        relevance: 0.7
      }
    ];

    // Filter by category if specified
    let results = mockResults;
    if (category) {
      results = results.filter(item => item.category === category);
    }

    // Simulate search relevance based on query
    results = results.map(item => ({
      ...item,
      relevance: Math.random() * 0.5 + 0.5 // Random relevance between 0.5 and 1.0
    })).sort((a, b) => b.relevance - a.relevance);

    return {
      query,
      category,
      results: results.slice(0, 3), // Return top 3 results
      totalFound: results.length,
      searchedAt: new Date().toISOString()
    };
  }

  async createSupportTicket(params, context) {
    const { title, description, priority, category } = params;
    const ticketId = `TKT-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    
    // In production, this would integrate with your ticketing system
    const ticket = {
      id: ticketId,
      title,
      description,
      priority: priority || 'medium',
      category: category || 'general',
      status: 'open',
      createdAt: new Date().toISOString(),
      createdBy: context.sessionId || 'voice-assistant',
      assignedTo: null,
      customerInfo: {
        phoneNumber: context.phoneNumber,
        sessionId: context.sessionId
      }
    };

    logger.info('Support ticket created', { ticketId, priority, category });

    return {
      ticket,
      message: `Support ticket ${ticketId} has been created successfully. You will receive updates on the progress.`,
      estimatedResponse: this.getEstimatedResponseTime(priority)
    };
  }

  async checkAccountStatus(params, context) {
    const { identifier, info_type } = params;
    
    // Mock account data - in production, integrate with your account system
    const mockAccount = {
      id: 'ACC-12345',
      status: 'active',
      type: 'premium',
      createdDate: '2023-01-15',
      lastActivity: new Date().toISOString(),
      phoneNumber: identifier,
      services: ['voice', 'data', 'messaging'],
      billing: {
        status: 'current',
        nextBillDate: '2024-02-01',
        amount: '$29.99'
      }
    };

    let result = {};
    
    switch (info_type) {
      case 'status':
        result = {
          accountId: mockAccount.id,
          status: mockAccount.status,
          type: mockAccount.type,
          lastActivity: mockAccount.lastActivity
        };
        break;
      case 'billing':
        result = mockAccount.billing;
        break;
      case 'services':
        result = {
          activeServices: mockAccount.services,
          serviceCount: mockAccount.services.length
        };
        break;
      case 'profile':
        result = {
          accountId: mockAccount.id,
          createdDate: mockAccount.createdDate,
          type: mockAccount.type,
          phoneNumber: mockAccount.phoneNumber
        };
        break;
      default:
        result = mockAccount;
    }

    return {
      identifier,
      infoType: info_type,
      data: result,
      queriedAt: new Date().toISOString(),
      note: 'This is demo account data. Integrate with real account system for production.'
    };
  }

  async scheduleCallback(params, context) {
    const { phone_number, preferred_time, reason } = params;
    const callbackId = `CB-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    
    // Parse preferred time
    let scheduledTime;
    try {
      scheduledTime = new Date(preferred_time).toISOString();
    } catch (error) {
      // Handle natural language time
      scheduledTime = this.parseNaturalTime(preferred_time);
    }

    const callback = {
      id: callbackId,
      phoneNumber: phone_number,
      scheduledTime,
      reason: reason || 'Follow-up call',
      status: 'scheduled',
      createdAt: new Date().toISOString(),
      requestedBy: context.sessionId,
      attempts: 0
    };

    logger.info('Callback scheduled', { callbackId, phoneNumber: phone_number, scheduledTime });

    return {
      callback,
      message: `Callback ${callbackId} has been scheduled for ${new Date(scheduledTime).toLocaleString()}`,
      confirmationNumber: callbackId
    };
  }

  parseNaturalTime(timeString) {
    // Simple natural language time parsing
    const now = new Date();
    const timeStr = timeString.toLowerCase();
    
    if (timeStr.includes('tomorrow')) {
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(10, 0, 0, 0); // Default to 10 AM
      return tomorrow.toISOString();
    }
    
    if (timeStr.includes('next week')) {
      const nextWeek = new Date(now);
      nextWeek.setDate(nextWeek.getDate() + 7);
      nextWeek.setHours(10, 0, 0, 0);
      return nextWeek.toISOString();
    }
    
    if (timeStr.includes('this afternoon')) {
      const afternoon = new Date(now);
      afternoon.setHours(14, 0, 0, 0); // 2 PM
      return afternoon.toISOString();
    }
    
    // Default to 1 hour from now
    const oneHour = new Date(now.getTime() + 60 * 60 * 1000);
    return oneHour.toISOString();
  }

  getEstimatedResponseTime(priority) {
    const responseTime = {
      urgent: '1 hour',
      high: '4 hours',
      medium: '24 hours',
      low: '48 hours'
    };
    
    return responseTime[priority] || '24 hours';
  }

  async generateFunctionCallsForAI() {
    // Return function definitions for OpenAI function calling
    const functions = [];
    
    for (const [name, func] of this.registeredFunctions.entries()) {
      if (func.enabled) {
        functions.push({
          name,
          description: func.description,
          parameters: func.parameters
        });
      }
    }
    
    return functions;
  }

  async executeFunctionFromAI(functionCall, context) {
    const { name, arguments: args } = functionCall;
    
    try {
      const parameters = typeof args === 'string' ? JSON.parse(args) : args;
      return await this.callFunction(name, parameters, context);
    } catch (error) {
      logger.error('Error executing AI function call:', error);
      return {
        success: false,
        error: `Failed to execute function ${name}: ${error.message}`,
        functionName: name
      };
    }
  }

  updateAverageExecutionTime(executionTime) {
    const totalCalls = this.functionStats.totalCalls;
    const currentAverage = this.functionStats.averageExecutionTime;
    
    this.functionStats.averageExecutionTime = 
      ((currentAverage * (totalCalls - 1)) + executionTime) / totalCalls;
  }

  getFunctionStats() {
    return {
      ...this.functionStats,
      successRate: this.functionStats.totalCalls > 0 
        ? (this.functionStats.successfulCalls / this.functionStats.totalCalls) * 100 
        : 0,
      registeredFunctions: this.registeredFunctions.size,
      enabledFunctions: Array.from(this.registeredFunctions.values()).filter(f => f.enabled).length,
      timestamp: new Date().toISOString()
    };
  }

  getAvailableFunctions() {
    const functions = [];
    
    for (const [name, func] of this.registeredFunctions.entries()) {
      functions.push({
        name,
        description: func.description,
        enabled: func.enabled,
        parameters: func.parameters,
        usageCount: this.functionStats.functionUsage[name] || 0
      });
    }
    
    return functions;
  }

  enableFunction(name) {
    const func = this.registeredFunctions.get(name);
    if (func) {
      func.enabled = true;
      logger.info(`Function enabled: ${name}`);
      return true;
    }
    return false;
  }

  disableFunction(name) {
    const func = this.registeredFunctions.get(name);
    if (func) {
      func.enabled = false;
      logger.info(`Function disabled: ${name}`);
      return true;
    }
    return false;
  }

  resetStats() {
    this.functionStats = {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      averageExecutionTime: 0,
      functionUsage: {}
    };
    logger.info('Function calling stats reset');
  }
}

module.exports = new FunctionCallingService();