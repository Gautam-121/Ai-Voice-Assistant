const logger = require('../utils/logger');
const aiConversationService = require('./aiConversationService');

class ConversationQualityService {
  constructor() {
    this.qualityMetrics = new Map();
    this.qualityThresholds = {
      excellent: 90,
      good: 75,
      fair: 60,
      poor: 40,
      very_poor: 0
    };
    
    this.weightings = {
      speechRecognitionAccuracy: 0.15,
      responseRelevance: 0.25,
      conversationFlow: 0.20,
      userSatisfaction: 0.20,
      resolutionEffectiveness: 0.15,
      technicalPerformance: 0.05
    };

    this.qualityStats = {
      conversationsAnalyzed: 0,
      averageQualityScore: 0,
      qualityDistribution: {},
      improvementSuggestions: {},
      trends: []
    };

    this.optimizationRules = new Map();
    this.initializeOptimizationRules();
  }

  initializeOptimizationRules() {
    // Define optimization rules for different quality issues
    this.optimizationRules.set('low_speech_recognition', {
      condition: (metrics) => metrics.speechRecognitionAccuracy < 0.6,
      suggestions: [
        'Implement audio preprocessing to improve speech quality',
        'Use advanced STT service (Deepgram) for low-quality audio',
        'Ask user to speak more clearly or move to quieter environment'
      ],
      priority: 'high'
    });

    this.optimizationRules.set('poor_response_relevance', {
      condition: (metrics) => metrics.responseRelevance < 0.7,
      suggestions: [
        'Improve prompt engineering for better context understanding',
        'Enhance intent recognition accuracy',
        'Add more domain-specific training data'
      ],
      priority: 'high'
    });

    this.optimizationRules.set('conversation_flow_issues', {
      condition: (metrics) => metrics.conversationFlow < 0.6,
      suggestions: [
        'Optimize state transitions in conversation flow',
        'Reduce response times for more natural flow',
        'Improve context management between turns'
      ],
      priority: 'medium'
    });

    this.optimizationRules.set('low_user_satisfaction', {
      condition: (metrics) => metrics.userSatisfaction < 0.6,
      suggestions: [
        'Review and improve conversation ending procedures',
        'Enhance empathy in AI responses',
        'Provide faster escalation to human agents'
      ],
      priority: 'high'
    });

    this.optimizationRules.set('poor_resolution', {
      condition: (metrics) => metrics.resolutionEffectiveness < 0.5,
      suggestions: [
        'Expand knowledge base and function capabilities',
        'Improve escalation criteria and processes',
        'Add more self-service options'
      ],
      priority: 'high'
    });

    this.optimizationRules.set('technical_performance', {
      condition: (metrics) => metrics.technicalPerformance < 0.7,
      suggestions: [
        'Optimize API response times',
        'Implement better caching strategies',
        'Upgrade infrastructure for better reliability'
      ],
      priority: 'medium'
    });
  }

  async analyzeConversationQuality(conversationData) {
    try {
      logger.info('Analyzing conversation quality', { 
        sessionId: conversationData.sessionId,
        turnCount: conversationData.conversationHistory?.length || 0
      });

      // Calculate individual quality metrics
      const metrics = await this.calculateQualityMetrics(conversationData);
      
      // Calculate overall quality score
      const overallScore = this.calculateOverallScore(metrics);
      
      // Determine quality level
      const qualityLevel = this.determineQualityLevel(overallScore);
      
      // Generate improvement suggestions
      const suggestions = this.generateImprovementSuggestions(metrics);
      
      // Analyze trends
      const trendAnalysis = await this.analyzeTrends(conversationData, metrics);

      const qualityAnalysis = {
        sessionId: conversationData.sessionId,
        overallScore,
        qualityLevel,
        metrics,
        suggestions,
        trendAnalysis,
        analyzedAt: new Date().toISOString(),
        
        // Additional context
        conversationContext: {
          duration: conversationData.duration || 0,
          turnCount: conversationData.conversationHistory?.length || 0,
          outcome: conversationData.outcome || 'unknown',
          userEmotion: conversationData.userEmotion || 'neutral',
          escalated: conversationData.escalated || false
        }
      };

      // Update statistics
      this.updateQualityStats(qualityAnalysis);

      logger.info('Conversation quality analysis completed', {
        sessionId: conversationData.sessionId,
        overallScore,
        qualityLevel,
        suggestionCount: suggestions.length
      });

      return qualityAnalysis;

    } catch (error) {
      logger.error('Error analyzing conversation quality:', error);
      return {
        sessionId: conversationData.sessionId,
        error: error.message,
        overallScore: 0,
        qualityLevel: 'error'
      };
    }
  }

  async calculateQualityMetrics(conversationData) {
    const metrics = {};

    // Speech Recognition Accuracy
    metrics.speechRecognitionAccuracy = this.calculateSpeechAccuracy(conversationData);

    // Response Relevance
    metrics.responseRelevance = await this.calculateResponseRelevance(conversationData);

    // Conversation Flow
    metrics.conversationFlow = this.calculateConversationFlow(conversationData);

    // User Satisfaction
    metrics.userSatisfaction = this.calculateUserSatisfaction(conversationData);

    // Resolution Effectiveness
    metrics.resolutionEffectiveness = this.calculateResolutionEffectiveness(conversationData);

    // Technical Performance
    metrics.technicalPerformance = this.calculateTechnicalPerformance(conversationData);

    return metrics;
  }

  calculateSpeechAccuracy(conversationData) {
    const history = conversationData.conversationHistory || [];
    
    if (history.length === 0) return 0.5; // Default for no data

    const confidenceScores = history
      .filter(turn => turn.confidence !== undefined)
      .map(turn => turn.confidence);

    if (confidenceScores.length === 0) return 0.5;

    const averageConfidence = confidenceScores.reduce((sum, conf) => sum + conf, 0) / confidenceScores.length;
    
    // Normalize confidence to 0-1 scale and adjust for quality assessment
    return Math.min(averageConfidence * 1.1, 1.0); // Slight boost as confidence tends to be conservative
  }

  async calculateResponseRelevance(conversationData) {
    try {
      const history = conversationData.conversationHistory || [];
      
      if (history.length === 0) return 0.5;

      let totalRelevance = 0;
      let relevanceCount = 0;

      // Use AI to assess response relevance for recent turns
      const recentTurns = history.slice(-5); // Last 5 turns
      
      for (const turn of recentTurns) {
        if (turn.userMessage && turn.assistantMessage) {
          const relevance = await this.assessResponseRelevance(
            turn.userMessage, 
            turn.assistantMessage,
            conversationData.context
          );
          
          if (relevance !== null) {
            totalRelevance += relevance;
            relevanceCount++;
          }
        }
      }

      return relevanceCount > 0 ? totalRelevance / relevanceCount : 0.5;

    } catch (error) {
      logger.error('Error calculating response relevance:', error);
      return 0.5; // Default on error
    }
  }

  async assessResponseRelevance(userMessage, assistantMessage, context) {
    try {
      // Simple heuristic-based relevance assessment
      // In production, this could use more sophisticated AI analysis
      
      let relevanceScore = 0.5; // Base score

      // Check for acknowledgment of user input
      if (assistantMessage.toLowerCase().includes(userMessage.toLowerCase().split(' ')[0])) {
        relevanceScore += 0.1;
      }

      // Check for appropriate length
      const responseLength = assistantMessage.split(' ').length;
      if (responseLength >= 10 && responseLength <= 40) {
        relevanceScore += 0.1;
      }

      // Check for question or next step
      if (assistantMessage.includes('?') || assistantMessage.toLowerCase().includes('can i') || 
          assistantMessage.toLowerCase().includes('would you')) {
        relevanceScore += 0.1;
      }

      // Check for empathetic language if user seems frustrated
      if (context?.userEmotion === 'frustrated' || context?.userEmotion === 'angry') {
        const empathyWords = ['sorry', 'understand', 'apologize', 'help'];
        if (empathyWords.some(word => assistantMessage.toLowerCase().includes(word))) {
          relevanceScore += 0.2;
        }
      }

      // Penalize for generic responses
      const genericPhrases = ['i understand', 'let me help', 'i can assist'];
      if (genericPhrases.some(phrase => assistantMessage.toLowerCase().includes(phrase))) {
        relevanceScore -= 0.1;
      }

      return Math.max(0, Math.min(1, relevanceScore));

    } catch (error) {
      logger.error('Error assessing response relevance:', error);
      return null;
    }
  }

  calculateConversationFlow(conversationData) {
    const history = conversationData.conversationHistory || [];
    
    if (history.length <= 1) return 0.8; // Short conversations are generally fine

    let flowScore = 0.8; // Base score

    // Check response times
    const responseTimes = history
      .filter(turn => turn.processingTime)
      .map(turn => turn.processingTime);

    if (responseTimes.length > 0) {
      const avgResponseTime = responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length;
      
      if (avgResponseTime < 2000) flowScore += 0.1; // Fast responses
      else if (avgResponseTime > 5000) flowScore -= 0.1; // Slow responses
    }

    // Check for conversation continuity
    const intents = history.map(turn => turn.intent || 'general');
    const intentChanges = intents.filter((intent, i) => i > 0 && intent !== intents[i-1]).length;
    
    if (intentChanges / intents.length < 0.3) { // Low intent change rate indicates good flow
      flowScore += 0.1;
    }

    // Check for repeated clarification requests
    const clarificationCount = history.filter(turn => 
      turn.assistantMessage && (
        turn.assistantMessage.toLowerCase().includes('repeat') ||
        turn.assistantMessage.toLowerCase().includes('understand') ||
        turn.assistantMessage.toLowerCase().includes('clarify')
      )
    ).length;

    if (clarificationCount > history.length * 0.3) { // Too many clarifications
      flowScore -= 0.2;
    }

    return Math.max(0, Math.min(1, flowScore));
  }

  calculateUserSatisfaction(conversationData) {
    // If explicit satisfaction score is available, use it
    if (conversationData.userSatisfaction !== undefined) {
      return conversationData.userSatisfaction / 5; // Normalize 1-5 scale to 0-1
    }

    // Infer satisfaction from conversation indicators
    let satisfactionScore = 0.6; // Base neutral score

    // Positive indicators
    if (conversationData.outcome === 'resolved') satisfactionScore += 0.2;
    if (conversationData.outcome === 'completed') satisfactionScore += 0.1;
    
    // Emotional indicators
    const emotion = conversationData.userEmotion || 'neutral';
    const emotionScores = {
      'happy': 0.2,
      'satisfied': 0.15,
      'neutral': 0,
      'confused': -0.1,
      'frustrated': -0.2,
      'angry': -0.3
    };
    satisfactionScore += emotionScores[emotion] || 0;

    // Duration indicators (very short or very long calls often indicate issues)
    const duration = conversationData.duration || 0;
    if (duration > 60 && duration < 300) { // 1-5 minutes is often ideal
      satisfactionScore += 0.1;
    } else if (duration > 600) { // Over 10 minutes might indicate difficulty
      satisfactionScore -= 0.1;
    }

    // Escalation is usually a negative indicator
    if (conversationData.escalated) {
      satisfactionScore -= 0.2;
    }

    return Math.max(0, Math.min(1, satisfactionScore));
  }

  calculateResolutionEffectiveness(conversationData) {
    let resolutionScore = 0.5; // Base score

    // Outcome-based scoring
    const outcomeScores = {
      'resolved': 1.0,
      'completed': 0.8,
      'transferred': 0.6,
      'escalated': 0.4,
      'abandoned': 0.2,
      'failed': 0.1
    };

    const outcome = conversationData.outcome || 'unknown';
    resolutionScore = outcomeScores[outcome] || 0.5;

    // Adjust based on conversation efficiency
    const turnCount = conversationData.conversationHistory?.length || 0;
    if (turnCount > 0) {
      if (outcome === 'resolved' && turnCount <= 5) {
        resolutionScore += 0.1; // Quick resolution bonus
      } else if (outcome === 'resolved' && turnCount > 10) {
        resolutionScore -= 0.1; // Penalty for lengthy resolution
      }
    }

    // Function usage indicates active problem-solving
    const functionsUsed = conversationData.functionsUsed || [];
    if (functionsUsed.length > 0 && outcome === 'resolved') {
      resolutionScore += 0.1;
    }

    return Math.max(0, Math.min(1, resolutionScore));
  }

  calculateTechnicalPerformance(conversationData) {
    let techScore = 0.8; // Base score assuming good performance

    // Response time performance
    const history = conversationData.conversationHistory || [];
    const responseTimes = history
      .filter(turn => turn.processingTime)
      .map(turn => turn.processingTime);

    if (responseTimes.length > 0) {
      const avgResponseTime = responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length;
      
      if (avgResponseTime < 1000) techScore += 0.1; // Very fast
      else if (avgResponseTime < 2000) techScore += 0.05; // Fast
      else if (avgResponseTime > 5000) techScore -= 0.2; // Too slow
    }

    // Error indicators
    const errorCount = history.filter(turn => 
      turn.error || turn.fallback || turn.provider === 'fallback'
    ).length;

    if (errorCount > 0) {
      techScore -= (errorCount / history.length) * 0.3;
    }

    // Service availability
    if (conversationData.serviceErrors) {
      techScore -= conversationData.serviceErrors * 0.1;
    }

    return Math.max(0, Math.min(1, techScore));
  }

  calculateOverallScore(metrics) {
    let overallScore = 0;

    for (const [metric, weight] of Object.entries(this.weightings)) {
      if (metrics[metric] !== undefined) {
        overallScore += metrics[metric] * weight;
      }
    }

    return Math.round(overallScore * 100); // Convert to 0-100 scale
  }

  determineQualityLevel(score) {
    for (const [level, threshold] of Object.entries(this.qualityThresholds)) {
      if (score >= threshold) {
        return level;
      }
    }
    return 'very_poor';
  }

  generateImprovementSuggestions(metrics) {
    const suggestions = [];

    for (const [ruleId, rule] of this.optimizationRules.entries()) {
      if (rule.condition(metrics)) {
        suggestions.push({
          category: ruleId,
          priority: rule.priority,
          suggestions: rule.suggestions,
          affectedMetric: this.getAffectedMetric(ruleId),
          currentValue: metrics[this.getAffectedMetric(ruleId)]
        });
      }
    }

    return suggestions.sort((a, b) => {
      const priorityOrder = { high: 3, medium: 2, low: 1 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });
  }

  getAffectedMetric(ruleId) {
    const metricMap = {
      'low_speech_recognition': 'speechRecognitionAccuracy',
      'poor_response_relevance': 'responseRelevance',
      'conversation_flow_issues': 'conversationFlow',
      'low_user_satisfaction': 'userSatisfaction',
      'poor_resolution': 'resolutionEffectiveness',
      'technical_performance': 'technicalPerformance'
    };

    return metricMap[ruleId] || 'unknown';
  }

  async analyzeTrends(conversationData, metrics) {
    // Simplified trend analysis - in production, this would analyze historical data
    return {
      improving: [],
      declining: [],
      stable: Object.keys(metrics),
      recommendations: [
        'Continue monitoring conversation quality metrics',
        'Implement regular quality review sessions',
        'Track improvements after implementing suggestions'
      ]
    };
  }

  updateQualityStats(qualityAnalysis) {
    this.qualityStats.conversationsAnalyzed++;
    
    // Update average quality score
    const totalAnalyzed = this.qualityStats.conversationsAnalyzed;
    const currentAverage = this.qualityStats.averageQualityScore;
    this.qualityStats.averageQualityScore = 
      ((currentAverage * (totalAnalyzed - 1)) + qualityAnalysis.overallScore) / totalAnalyzed;

    // Update quality distribution
    const level = qualityAnalysis.qualityLevel;
    this.qualityStats.qualityDistribution[level] = 
      (this.qualityStats.qualityDistribution[level] || 0) + 1;

    // Track improvement suggestions
    qualityAnalysis.suggestions.forEach(suggestion => {
      this.qualityStats.improvementSuggestions[suggestion.category] = 
        (this.qualityStats.improvementSuggestions[suggestion.category] || 0) + 1;
    });
  }

  async generateQualityReport(timeframe = '24h') {
    try {
      const report = {
        timeframe,
        generatedAt: new Date().toISOString(),
        summary: {
          conversationsAnalyzed: this.qualityStats.conversationsAnalyzed,
          averageQualityScore: this.qualityStats.averageQualityScore,
          distributionByLevel: this.qualityStats.qualityDistribution
        },
        topIssues: this.getTopQualityIssues(),
        recommendations: this.getPriorityRecommendations(),
        trends: this.qualityStats.trends
      };

      return report;

    } catch (error) {
      logger.error('Error generating quality report:', error);
      return {
        error: error.message,
        generatedAt: new Date().toISOString()
      };
    }
  }

  getTopQualityIssues() {
    const issues = Object.entries(this.qualityStats.improvementSuggestions)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 5)
      .map(([category, count]) => ({ category, occurrences: count }));

    return issues;
  }

  getPriorityRecommendations() {
    const allSuggestions = [];
    
    for (const [ruleId, rule] of this.optimizationRules.entries()) {
      const occurrences = this.qualityStats.improvementSuggestions[ruleId] || 0;
      
      if (occurrences > 0) {
        allSuggestions.push({
          category: ruleId,
          priority: rule.priority,
          occurrences,
          suggestions: rule.suggestions
        });
      }
    }

    return allSuggestions
      .sort((a, b) => {
        const priorityOrder = { high: 3, medium: 2, low: 1 };
        if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
          return priorityOrder[b.priority] - priorityOrder[a.priority];
        }
        return b.occurrences - a.occurrences;
      })
      .slice(0, 10);
  }

  getQualityStats() {
    return {
      ...this.qualityStats,
      qualityThresholds: this.qualityThresholds,
      metricWeightings: this.weightings,
      timestamp: new Date().toISOString()
    };
  }

  resetStats() {
    this.qualityStats = {
      conversationsAnalyzed: 0,
      averageQualityScore: 0,
      qualityDistribution: {},
      improvementSuggestions: {},
      trends: []
    };
    logger.info('Conversation quality stats reset');
  }
}

module.exports = new ConversationQualityService();