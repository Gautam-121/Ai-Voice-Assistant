const OpenAI = require('openai');
const logger = require('../utils/logger');
const NodeCache = require('node-cache');

class AIConversationService {
  constructor() {
    this.openai = null;
    this.cache = new NodeCache({ stdTTL: 900 }); // 15 minutes cache
    this.model = 'gpt-4-turbo-preview';
    this.maxTokens = 150; // Keep responses concise for voice
    this.temperature = 0.7;
    
    this.conversationStats = {
      totalRequests: 0,
      successfulResponses: 0,
      failedResponses: 0,
      averageResponseTime: 0,
      averageTokensUsed: 0,
      totalTokensCost: 0
    };

    this.initializeOpenAI();
  }

  initializeOpenAI() {
    try {
      if (process.env.OPENAI_API_KEY) {
        this.openai = new OpenAI({
          apiKey: process.env.OPENAI_API_KEY
        });
        logger.info('OpenAI client initialized successfully');
      } else {
        logger.warn('OpenAI API key not provided, AI features will be disabled');
      }
    } catch (error) {
      logger.error('Error initializing OpenAI client:', error);
    }
  }

  async generateResponse(userInput, conversationContext = {}) {
    const startTime = Date.now();
    this.conversationStats.totalRequests++;

    try {
      if (!this.openai) {
        throw new Error('OpenAI client not initialized');
      }

      logger.info('Generating AI response', { 
        userInput: userInput.substring(0, 100),
        context: conversationContext.intent || 'general'
      });

      // Build conversation messages
      const messages = this.buildConversationMessages(userInput, conversationContext);

      // Generate response with OpenAI
      const completion = await this.openai.chat.completions.create({
        model: this.model,
        messages,
        max_tokens: this.maxTokens,
        temperature: this.temperature,
        presence_penalty: 0.1, // Encourage diverse responses
        frequency_penalty: 0.1, // Reduce repetition
        user: conversationContext.userId || 'anonymous'
      });

      const response = completion.choices[0]?.message?.content;
      const tokensUsed = completion.usage?.total_tokens || 0;
      const responseTime = Date.now() - startTime;

      if (!response) {
        throw new Error('No response generated from OpenAI');
      }

      // Update statistics
      this.conversationStats.successfulResponses++;
      this.updateAverageResponseTime(responseTime);
      this.updateAverageTokensUsed(tokensUsed);
      this.conversationStats.totalTokensCost += this.calculateTokenCost(tokensUsed);

      // Optimize response for voice
      const optimizedResponse = this.optimizeForVoice(response, conversationContext);

      const result = {
        response: optimizedResponse,
        originalResponse: response,
        confidence: 0.9, // High confidence for GPT-4 responses
        intent: this.extractIntent(userInput, response),
        sentiment: this.analyzeSentiment(response),
        tokensUsed,
        responseTime,
        model: this.model,
        conversationTurn: conversationContext.turnCount || 1,
        metadata: {
          userInput,
          context: conversationContext,
          timestamp: new Date().toISOString()
        }
      };

      logger.info('AI response generated successfully', {
        responseLength: optimizedResponse.length,
        tokensUsed,
        responseTime,
        intent: result.intent
      });

      return result;

    } catch (error) {
      this.conversationStats.failedResponses++;
      logger.error('Error generating AI response:', error);

      // Return fallback response
      return this.generateFallbackResponse(userInput, conversationContext, error);
    }
  }

  buildConversationMessages(userInput, context) {
    const messages = [];

    // System prompt - optimized for voice interactions
    const systemPrompt = this.buildSystemPrompt(context);
    messages.push({
      role: 'system',
      content: systemPrompt
    });

    // Add conversation history if available
    if (context.conversationHistory && context.conversationHistory.length > 0) {
      // Limit history to last 6 messages to stay within token limits
      const recentHistory = context.conversationHistory.slice(-6);
      
      for (const turn of recentHistory) {
        if (turn.userMessage) {
          messages.push({
            role: 'user',
            content: turn.userMessage
          });
        }
        if (turn.assistantMessage) {
          messages.push({
            role: 'assistant',
            content: turn.assistantMessage
          });
        }
      }
    }

    // Add current user input
    messages.push({
      role: 'user',
      content: userInput
    });

    return messages;
  }

  buildSystemPrompt(context) {
    const basePrompt = `You are a helpful AI voice assistant handling phone calls. Your responses must be:

CRITICAL VOICE REQUIREMENTS:
- Keep responses under 2 sentences (maximum 30 words)
- Use conversational, natural language suitable for speaking
- Never use formatting, bullet points, or special characters
- Speak directly to the caller using "you" and "I"
- End with a clear question or next step when appropriate

CONVERSATION STYLE:
- Professional but friendly and approachable
- Patient and understanding, especially if the caller seems confused
- Confident but not pushy
- Acknowledge the caller's input before responding

PHONE CALL CONTEXT:
- This is a live phone conversation, not text chat
- Callers may have background noise or poor connection
- Responses will be converted to speech, so prioritize clarity
- If you don't understand something, ask for clarification politely`;

    // Add context-specific instructions
    if (context.userEmotion) {
      switch (context.userEmotion) {
        case 'frustrated':
          return basePrompt + '\n\nThe caller seems frustrated. Be extra patient, empathetic, and solution-focused. Acknowledge their concern first.';
        case 'confused':
          return basePrompt + '\n\nThe caller seems confused. Speak slowly, use simple language, and break down complex information into steps.';
        case 'happy':
          return basePrompt + '\n\nThe caller seems happy or positive. Match their energy while staying professional.';
        case 'urgent':
          return basePrompt + '\n\nThe caller has an urgent matter. Be efficient and direct while remaining helpful.';
      }
    }

    if (context.isFirstCall) {
      return basePrompt + '\n\nThis is the caller\'s first interaction. Provide a warm welcome and brief explanation of how you can help.';
    }

    if (context.intent) {
      switch (context.intent) {
        case 'support':
          return basePrompt + '\n\nThe caller needs support or has a problem. Focus on understanding their issue and providing solutions.';
        case 'information':
          return basePrompt + '\n\nThe caller is seeking information. Provide clear, accurate information and ask if they need more details.';
        case 'complaint':
          return basePrompt + '\n\nThe caller has a complaint. Listen carefully, acknowledge their concern, and work toward resolution.';
      }
    }

    return basePrompt;
  }

  optimizeForVoice(response, context) {
    let optimized = response;

    // Remove formatting and special characters
    optimized = optimized.replace(/\*\*(.*?)\*\*/g, '$1'); // Remove bold
    optimized = optimized.replace(/\*(.*?)\*/g, '$1'); // Remove italic
    optimized = optimized.replace(/`(.*?)`/g, '$1'); // Remove code formatting
    optimized = optimized.replace(/\[(.*?)\]\(.*?\)/g, '$1'); // Remove markdown links
    optimized = optimized.replace(/[•\-\*]\s+/g, ''); // Remove bullet points
    optimized = optimized.replace(/\n+/g, ' '); // Replace line breaks with spaces
    optimized = optimized.replace(/\s+/g, ' '); // Normalize whitespace

    // Ensure proper sentence ending
    if (!optimized.match(/[.!?]$/)) {
      optimized += '.';
    }

    // Add natural pauses for better speech flow
    optimized = optimized.replace(/,\s+/g, ', ');
    optimized = optimized.replace(/\.\s+/g, '. ');

    // Handle phone-specific terms
    optimized = optimized.replace(/\bemail\b/gi, 'e-mail');
    optimized = optimized.replace(/\bURL\b/gi, 'web address');
    optimized = optimized.replace(/\bAPI\b/gi, 'A P I');

    // Ensure response length is appropriate for voice
    const words = optimized.split(' ');
    if (words.length > 40) {
      // Truncate and add natural ending
      optimized = words.slice(0, 35).join(' ') + '. Is there anything specific you\'d like to know?';
    }

    return optimized.trim();
  }

  extractIntent(userInput, response) {
    const input = userInput.toLowerCase();
    
    // Simple intent detection based on keywords
    if (input.includes('help') || input.includes('problem') || input.includes('issue')) {
      return 'support';
    }
    if (input.includes('information') || input.includes('know') || input.includes('tell me')) {
      return 'information';
    }
    if (input.includes('complaint') || input.includes('wrong') || input.includes('bad')) {
      return 'complaint';
    }
    if (input.includes('thank') || input.includes('goodbye') || input.includes('bye')) {
      return 'closing';
    }
    if (input.includes('schedule') || input.includes('appointment') || input.includes('meeting')) {
      return 'scheduling';
    }
    
    return 'general';
  }

  analyzeSentiment(text) {
    const positiveWords = ['good', 'great', 'excellent', 'wonderful', 'perfect', 'thank', 'happy', 'pleased'];
    const negativeWords = ['bad', 'terrible', 'awful', 'wrong', 'problem', 'issue', 'complaint', 'frustrated'];
    
    const words = text.toLowerCase().split(/\s+/);
    let positiveCount = 0;
    let negativeCount = 0;
    
    words.forEach(word => {
      if (positiveWords.some(pos => word.includes(pos))) positiveCount++;
      if (negativeWords.some(neg => word.includes(neg))) negativeCount++;
    });
    
    if (positiveCount > negativeCount) return 'positive';
    if (negativeCount > positiveCount) return 'negative';
    return 'neutral';
  }

  generateFallbackResponse(userInput, context, error) {
    logger.error('Using fallback response due to AI failure:', error);

    const fallbackResponses = [
      "I understand what you're saying. Let me help you with that.",
      "I hear you. Can you tell me a bit more about what you need?",
      "I'm here to help. What specifically can I assist you with?",
      "Thank you for that information. How can I best help you today?",
      "I want to make sure I understand correctly. Could you tell me more?"
    ];

    const randomResponse = fallbackResponses[Math.floor(Math.random() * fallbackResponses.length)];

    return {
      response: randomResponse,
      originalResponse: randomResponse,
      confidence: 0.3,
      intent: 'general',
      sentiment: 'neutral',
      tokensUsed: 0,
      responseTime: 0,
      model: 'fallback',
      error: error.message,
      fallback: true,
      metadata: {
        userInput,
        context,
        timestamp: new Date().toISOString()
      }
    };
  }

  async analyzeConversationQuality(conversationHistory) {
    try {
      if (!this.openai || !conversationHistory || conversationHistory.length === 0) {
        return { quality: 'unknown', score: 0, recommendations: [] };
      }

      const analysisPrompt = `Analyze this phone conversation for quality. Rate from 1-10 and provide brief recommendations:

Conversation turns: ${conversationHistory.length}
Recent exchanges:
${conversationHistory.slice(-4).map(turn => 
  `User: ${turn.userMessage}\nAssistant: ${turn.assistantMessage}`
).join('\n\n')}

Provide a JSON response with: {"score": number, "quality": "excellent/good/fair/poor", "recommendations": [string array]}`;

      const completion = await this.openai.chat.completions.create({
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: analysisPrompt }],
        max_tokens: 200,
        temperature: 0.3
      });

      const analysis = JSON.parse(completion.choices[0].message.content);
      return analysis;

    } catch (error) {
      logger.error('Error analyzing conversation quality:', error);
      return { quality: 'unknown', score: 0, recommendations: [] };
    }
  }

  calculateTokenCost(tokens) {
    // GPT-4 pricing (approximate)
    const costPer1kTokens = 0.03; // $0.03 per 1K tokens
    return (tokens / 1000) * costPer1kTokens;
  }

  updateAverageResponseTime(responseTime) {
    const totalRequests = this.conversationStats.totalRequests;
    const currentAverage = this.conversationStats.averageResponseTime;
    
    this.conversationStats.averageResponseTime = 
      ((currentAverage * (totalRequests - 1)) + responseTime) / totalRequests;
  }

  updateAverageTokensUsed(tokensUsed) {
    const successful = this.conversationStats.successfulResponses;
    const currentAverage = this.conversationStats.averageTokensUsed;
    
    this.conversationStats.averageTokensUsed = 
      ((currentAverage * (successful - 1)) + tokensUsed) / successful;
  }

  getConversationStats() {
    return {
      ...this.conversationStats,
      successRate: this.conversationStats.totalRequests > 0 
        ? (this.conversationStats.successfulResponses / this.conversationStats.totalRequests) * 100 
        : 0,
      averageCostPerRequest: this.conversationStats.successfulResponses > 0
        ? this.conversationStats.totalTokensCost / this.conversationStats.successfulResponses
        : 0,
      cacheStats: this.cache.getStats(),
      timestamp: new Date().toISOString()
    };
  }

  async getModelStatus() {
    try {
      if (!this.openai) {
        return { available: false, error: 'OpenAI client not initialized' };
      }

      // Test with a simple request
      const testResponse = await this.openai.chat.completions.create({
        model: this.model,
        messages: [{ role: 'user', content: 'Test' }],
        max_tokens: 5
      });

      return {
        available: true,
        model: this.model,
        maxTokens: this.maxTokens,
        temperature: this.temperature,
        lastTest: new Date().toISOString()
      };

    } catch (error) {
      logger.error('OpenAI model status check failed:', error);
      return {
        available: false,
        error: error.message,
        lastTest: new Date().toISOString()
      };
    }
  }

  clearCache() {
    this.cache.flushAll();
    logger.info('AI conversation cache cleared');
  }

  resetStats() {
    this.conversationStats = {
      totalRequests: 0,
      successfulResponses: 0,
      failedResponses: 0,
      averageResponseTime: 0,
      averageTokensUsed: 0,
      totalTokensCost: 0
    };
    logger.info('AI conversation stats reset');
  }
}

module.exports = new AIConversationService();