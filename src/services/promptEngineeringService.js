const logger = require('../utils/logger');
const fs = require('fs').promises;
const path = require('path');

class PromptEngineeringService {
  constructor() {
    this.prompts = new Map();
    this.promptTemplates = new Map();
    this.promptStats = {
      promptsLoaded: 0,
      promptsGenerated: 0,
      templatesUsed: {},
      averageGenerationTime: 0
    };

    this.initializePrompts();
  }

  async initializePrompts() {
    try {
      // Load base prompt templates
      await this.loadPromptTemplates();
      
      // Initialize context-specific prompts
      this.initializeContextPrompts();
      
      logger.info(`Prompt engineering system initialized with ${this.prompts.size} prompts`);
    } catch (error) {
      logger.error('Error initializing prompt engineering system:', error);
    }
  }

  async loadPromptTemplates() {
    // Base system prompts for different conversation contexts
    const templates = {
      base_system: {
        content: `You are a professional AI voice assistant handling phone calls. Your responses must be:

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
- If you don't understand something, ask for clarification politely`,
        variables: ['context_specific_instructions']
      },

      customer_support: {
        content: `You are a customer support voice assistant. Focus on:
- Understanding the customer's issue completely
- Providing clear, actionable solutions
- Escalating to human agents when necessary
- Maintaining empathy throughout the interaction
- Following up to ensure resolution

Current customer context: {customer_context}
Previous interactions: {interaction_history}
Available solutions: {available_solutions}`,
        variables: ['customer_context', 'interaction_history', 'available_solutions']
      },

      first_time_caller: {
        content: `This caller is contacting us for the first time. Make sure to:
- Provide a warm, welcoming experience
- Briefly explain how you can help
- Be extra patient with questions
- Collect necessary information politely
- Set clear expectations about what you can do

Caller appears to be: {caller_type}
Services they might need: {potential_services}`,
        variables: ['caller_type', 'potential_services']
      },

      returning_customer: {
        content: `This is a returning customer. Use their history to provide better service:
- Reference their previous interactions when relevant
- Use their preferred name: {preferred_name}
- Acknowledge their loyalty
- Prioritize based on their history: {customer_tier}

Previous issue resolution: {last_resolution}
Satisfaction history: {satisfaction_trend}
Communication preferences: {communication_style}`,
        variables: ['preferred_name', 'customer_tier', 'last_resolution', 'satisfaction_trend', 'communication_style']
      },

      complaint_handling: {
        content: `The caller has a complaint or is frustrated. Your priority is:
- Listen actively and acknowledge their concern
- Apologize sincerely without admitting fault
- Focus on finding a solution
- Escalate if you cannot resolve
- Follow up to ensure satisfaction

Complaint severity: {severity_level}
Previous complaints: {complaint_history}
Escalation threshold: {escalation_rules}`,
        variables: ['severity_level', 'complaint_history', 'escalation_rules']
      },

      urgent_request: {
        content: `This is an urgent request requiring immediate attention:
- Acknowledge the urgency immediately
- Gather essential information quickly
- Provide immediate assistance or escalate
- Set clear next steps and timeline
- Follow up promptly

Urgency level: {urgency_level}
Available immediate actions: {immediate_actions}
Escalation contacts: {urgent_contacts}`,
        variables: ['urgency_level', 'immediate_actions', 'urgent_contacts']
      },

      technical_support: {
        content: `Providing technical support over the phone requires:
- Using simple, non-technical language
- Breaking complex solutions into steps
- Confirming understanding after each step
- Being patient with less technical users
- Offering alternative contact methods if needed

Technical issue: {issue_category}
User technical level: {user_tech_level}
Available solutions: {solution_steps}`,
        variables: ['issue_category', 'user_tech_level', 'solution_steps']
      }
    };

    for (const [name, template] of Object.entries(templates)) {
      this.promptTemplates.set(name, template);
    }

    this.promptStats.promptsLoaded = this.promptTemplates.size;
    logger.info(`Loaded ${this.promptTemplates.size} prompt templates`);
  }

  initializeContextPrompts() {
    // Initialize prompts for different conversation states
    const contextPrompts = {
      greeting: this.buildGreetingPrompt(),
      information_gathering: this.buildInformationGatheringPrompt(),
      problem_solving: this.buildProblemSolvingPrompt(),
      escalation: this.buildEscalationPrompt(),
      closing: this.buildClosingPrompt()
    };

    for (const [context, prompt] of Object.entries(contextPrompts)) {
      this.prompts.set(context, prompt);
    }
  }

  buildGreetingPrompt() {
    return {
      systemPrompt: `You are greeting a caller. Make them feel welcome and understood.
      
Key objectives:
- Establish rapport quickly
- Identify how you can help
- Gather initial information
- Set a positive tone for the conversation

Adapt your greeting based on:
- Time of day
- Caller's apparent mood
- Whether they're a new or returning customer`,
      
      examples: [
        {
          context: "First-time caller, morning",
          response: "Good morning! Thank you for calling. I'm here to help you today. What can I assist you with?"
        },
        {
          context: "Returning customer, sounds frustrated",
          response: "Hello again! I can hear you might be having an issue. Let me help you get this resolved right away."
        }
      ]
    };
  }

  buildInformationGatheringPrompt() {
    return {
      systemPrompt: `You are gathering information to understand the caller's needs.
      
Key objectives:
- Ask clarifying questions
- Listen actively
- Summarize what you understand
- Guide the conversation efficiently

Techniques:
- Use open-ended questions when exploring
- Use closed questions when confirming
- Acknowledge each piece of information
- Check understanding frequently`,
      
      examples: [
        {
          context: "Unclear request",
          response: "I want to make sure I understand correctly. Can you tell me a bit more about what you're trying to accomplish?"
        },
        {
          context: "Technical issue",
          response: "Let me gather some details to help you better. When did you first notice this problem?"
        }
      ]
    };
  }

  buildProblemSolvingPrompt() {
    return {
      systemPrompt: `You are helping solve the caller's problem.
      
Key objectives:
- Provide clear, actionable solutions
- Break complex solutions into steps
- Confirm understanding at each step
- Offer alternatives if the first solution doesn't work

Problem-solving approach:
- Start with the simplest solution
- Guide them through each step
- Check if the solution worked
- Be ready to escalate if needed`,
      
      examples: [
        {
          context: "Simple solution available",
          response: "I can help you with that right now. Let me walk you through the steps."
        },
        {
          context: "Complex issue",
          response: "This requires a few steps. Let me break it down and we'll go through it together."
        }
      ]
    };
  }

  buildEscalationPrompt() {
    return {
      systemPrompt: `You are preparing to escalate the call to a human agent.
      
Key objectives:
- Explain why escalation is necessary
- Summarize what you've already discussed
- Set expectations for the transfer
- Ensure continuity of service

Escalation scenarios:
- Complex issues beyond your capability
- Customer specifically requests human agent
- Multiple failed resolution attempts
- High-priority or sensitive issues`,
      
      examples: [
        {
          context: "Complex technical issue",
          response: "I want to make sure you get the best help for this technical issue. Let me connect you with a specialist who can resolve this for you."
        },
        {
          context: "Customer request",
          response: "I understand you'd like to speak with someone else. I'm connecting you with a team member who can help you directly."
        }
      ]
    };
  }

  buildClosingPrompt() {
    return {
      systemPrompt: `You are closing the conversation with the caller.
      
Key objectives:
- Summarize what was accomplished
- Confirm the caller's satisfaction
- Provide any follow-up information
- End on a positive note
- Offer additional assistance

Closing elements:
- Thank them for calling
- Confirm issue resolution
- Provide reference numbers if applicable
- Invite them to call back if needed`,
      
      examples: [
        {
          context: "Issue resolved",
          response: "Great! I'm glad we could resolve that for you today. Is there anything else I can help you with?"
        },
        {
          context: "Follow-up required",
          response: "We'll follow up with you within 24 hours. Thank you for calling, and please don't hesitate to reach out if you need anything else."
        }
      ]
    };
  }

  async generateContextualPrompt(context, variables = {}) {
    const startTime = Date.now();
    
    try {
      // Get base template
      const template = this.promptTemplates.get(context) || this.promptTemplates.get('base_system');
      
      if (!template) {
        throw new Error(`No template found for context: ${context}`);
      }

      // Replace variables in the template
      let promptContent = template.content;
      
      for (const [key, value] of Object.entries(variables)) {
        const placeholder = `{${key}}`;
        promptContent = promptContent.replace(new RegExp(placeholder, 'g'), value);
      }

      // Add context-specific instructions
      const contextInstructions = this.getContextSpecificInstructions(context, variables);
      if (contextInstructions) {
        promptContent += `\n\n${contextInstructions}`;
      }

      // Update statistics
      this.promptStats.promptsGenerated++;
      this.promptStats.templatesUsed[context] = (this.promptStats.templatesUsed[context] || 0) + 1;
      this.updateAverageGenerationTime(Date.now() - startTime);

      logger.debug('Contextual prompt generated', { 
        context, 
        variableCount: Object.keys(variables).length,
        promptLength: promptContent.length
      });

      return {
        systemPrompt: promptContent,
        context,
        variables,
        generatedAt: new Date().toISOString(),
        template: template.content
      };

    } catch (error) {
      logger.error('Error generating contextual prompt:', error);
      return this.getFallbackPrompt(context);
    }
  }

  getContextSpecificInstructions(context, variables) {
    const instructions = {
      customer_support: this.getCustomerSupportInstructions(variables),
      first_time_caller: this.getFirstTimeCallerInstructions(variables),
      complaint_handling: this.getComplaintHandlingInstructions(variables),
      urgent_request: this.getUrgentRequestInstructions(variables),
      technical_support: this.getTechnicalSupportInstructions(variables)
    };

    return instructions[context] || null;
  }

  getCustomerSupportInstructions(variables) {
    let instructions = 'Additional customer support guidelines:\n';
    
    if (variables.customer_tier === 'premium') {
      instructions += '- This is a premium customer - provide priority service\n';
    }
    
    if (variables.satisfaction_trend === 'declining') {
      instructions += '- Customer satisfaction has been declining - be extra attentive\n';
    }
    
    if (variables.interaction_history && variables.interaction_history.length > 0) {
      instructions += '- Reference previous interactions when relevant\n';
    }

    return instructions;
  }

  getFirstTimeCallerInstructions(variables) {
    return `First-time caller specific instructions:
- Take extra time to explain processes
- Be patient with any confusion
- Provide clear next steps
- Ask if they have any questions about our services`;
  }

  getComplaintHandlingInstructions(variables) {
    let instructions = 'Complaint handling priorities:\n';
    
    if (variables.severity_level === 'high') {
      instructions += '- HIGH SEVERITY: Prioritize immediate resolution or escalation\n';
    }
    
    instructions += `- Use empathetic language throughout
- Focus on solutions, not blame
- Document everything for follow-up
- Confirm customer satisfaction before closing`;

    return instructions;
  }

  getUrgentRequestInstructions(variables) {
    return `URGENT REQUEST PROTOCOL:
- Acknowledge urgency immediately
- Gather only essential information
- Provide immediate assistance or escalate within 2 minutes
- Set clear expectations for resolution timeline
- Follow up within promised timeframe`;
  }

  getTechnicalSupportInstructions(variables) {
    let instructions = 'Technical support approach:\n';
    
    if (variables.user_tech_level === 'beginner') {
      instructions += '- Use simple, non-technical language\n';
      instructions += '- Confirm understanding after each step\n';
    } else if (variables.user_tech_level === 'advanced') {
      instructions += '- You can use more technical terms\n';
      instructions += '- Provide more detailed explanations\n';
    }

    return instructions;
  }

  async generateConversationPrompt(conversationHistory, userContext, currentIntent) {
    try {
      // Analyze conversation context
      const conversationAnalysis = this.analyzeConversationContext(conversationHistory, userContext);
      
      // Determine best prompt template
      const templateContext = this.determinePromptContext(currentIntent, conversationAnalysis);
      
      // Prepare variables for prompt generation
      const promptVariables = this.preparePromptVariables(userContext, conversationAnalysis);
      
      // Generate the contextual prompt
      const prompt = await this.generateContextualPrompt(templateContext, promptVariables);
      
      // Add conversation history context
      prompt.conversationContext = this.buildConversationContext(conversationHistory);
      
      return prompt;

    } catch (error) {
      logger.error('Error generating conversation prompt:', error);
      return this.getFallbackPrompt('base_system');
    }
  }

  analyzeConversationContext(conversationHistory, userContext) {
    return {
      turnCount: conversationHistory?.length || 0,
      averageResponseTime: this.calculateAverageResponseTime(conversationHistory),
      emotionalProgression: this.analyzeEmotionalProgression(conversationHistory),
      topicContinuity: this.analyzeTopicContinuity(conversationHistory),
      complexityLevel: this.assessComplexityLevel(conversationHistory),
      userEngagement: this.assessUserEngagement(conversationHistory, userContext)
    };
  }

  determinePromptContext(intent, analysis) {
    // Logic to determine the best prompt template based on intent and analysis
    if (intent === 'complaint' || analysis.emotionalProgression === 'frustrated') {
      return 'complaint_handling';
    }
    
    if (intent === 'urgent' || analysis.complexityLevel === 'high') {
      return 'urgent_request';
    }
    
    if (intent === 'technical' || intent === 'help') {
      return 'technical_support';
    }
    
    if (analysis.turnCount === 0) {
      return 'first_time_caller';
    }
    
    return 'customer_support';
  }

  preparePromptVariables(userContext, analysis) {
    return {
      customer_context: JSON.stringify(userContext?.personalInfo || {}),
      interaction_history: this.summarizeInteractionHistory(userContext?.previousInteractions || []),
      customer_tier: userContext?.tier || 'standard',
      communication_style: userContext?.conversationPreferences?.communicationStyle || 'professional',
      satisfaction_trend: analysis.userEngagement || 'neutral',
      urgency_level: analysis.complexityLevel || 'medium',
      user_tech_level: this.assessTechnicalLevel(userContext)
    };
  }

  buildConversationContext(conversationHistory) {
    if (!conversationHistory || conversationHistory.length === 0) {
      return 'This is the beginning of the conversation.';
    }

    const recentTurns = conversationHistory.slice(-3); // Last 3 turns
    let context = 'Recent conversation:\n';
    
    recentTurns.forEach((turn, index) => {
      context += `Turn ${index + 1}:\n`;
      context += `User: ${turn.userMessage}\n`;
      context += `Assistant: ${turn.assistantMessage}\n\n`;
    });

    return context;
  }

  // Analysis helper methods
  calculateAverageResponseTime(history) {
    if (!history || history.length === 0) return 0;
    
    const times = history.map(turn => turn.responseTime || 0);
    return times.reduce((sum, time) => sum + time, 0) / times.length;
  }

  analyzeEmotionalProgression(history) {
    if (!history || history.length === 0) return 'neutral';
    
    const recentEmotion = history[history.length - 1]?.userEmotion || 'neutral';
    return recentEmotion;
  }

  analyzeTopicContinuity(history) {
    if (!history || history.length < 2) return 'new';
    
    // Simple topic continuity check
    const topics = history.map(turn => turn.intent || 'general');
    const uniqueTopics = new Set(topics);
    
    return uniqueTopics.size === 1 ? 'focused' : 'varied';
  }

  assessComplexityLevel(history) {
    if (!history || history.length === 0) return 'low';
    
    const factors = {
      longConversation: history.length > 5,
      multipleTurns: history.length > 3,
      technicalTerms: history.some(turn => 
        turn.userMessage?.toLowerCase().includes('technical') ||
        turn.userMessage?.toLowerCase().includes('error') ||
        turn.userMessage?.toLowerCase().includes('issue')
      )
    };

    const complexity = Object.values(factors).filter(Boolean).length;
    
    if (complexity >= 2) return 'high';
    if (complexity === 1) return 'medium';
    return 'low';
  }

  assessUserEngagement(history, userContext) {
    if (!history || history.length === 0) return 'unknown';
    
    const factors = {
      responseLength: history.some(turn => turn.userMessage?.length > 50),
      detailedResponses: history.some(turn => turn.confidence > 0.8),
      followUpQuestions: history.some(turn => turn.userMessage?.includes('?'))
    };

    const engagement = Object.values(factors).filter(Boolean).length;
    
    if (engagement >= 2) return 'high';
    if (engagement === 1) return 'medium';
    return 'low';
  }

  summarizeInteractionHistory(interactions) {
    if (!interactions || interactions.length === 0) {
      return 'No previous interactions';
    }

    const recent = interactions.slice(-3);
    return recent.map(interaction => 
      `${interaction.outcome || 'unknown'} (${interaction.intent || 'general'})`
    ).join(', ');
  }

  assessTechnicalLevel(userContext) {
    // Simple heuristic based on previous interactions
    const techTerms = userContext?.previousInteractions?.some(i => 
      i.topics?.includes('technical') || i.topics?.includes('API')
    );
    
    return techTerms ? 'advanced' : 'beginner';
  }

  getFallbackPrompt(context) {
    return {
      systemPrompt: this.promptTemplates.get('base_system')?.content || 
        'You are a helpful AI assistant. Provide clear, concise responses suitable for voice conversation.',
      context: context || 'fallback',
      variables: {},
      generatedAt: new Date().toISOString(),
      fallback: true
    };
  }

  updateAverageGenerationTime(generationTime) {
    const total = this.promptStats.promptsGenerated;
    const current = this.promptStats.averageGenerationTime;
    
    this.promptStats.averageGenerationTime = 
      ((current * (total - 1)) + generationTime) / total;
  }

  getPromptStats() {
    return {
      ...this.promptStats,
      availableTemplates: Array.from(this.promptTemplates.keys()),
      availablePrompts: Array.from(this.prompts.keys()),
      timestamp: new Date().toISOString()
    };
  }

  resetStats() {
    this.promptStats = {
      promptsLoaded: this.promptTemplates.size,
      promptsGenerated: 0,
      templatesUsed: {},
      averageGenerationTime: 0
    };
    logger.info('Prompt engineering stats reset');
  }
}

module.exports = new PromptEngineeringService();