const speechRecognitionService = require('./speechRecognitionService');
const textToSpeechService = require('./textToSpeechService');
const logger = require('../utils/logger');
const NodeCache = require('node-cache');

class SpeechProcessingService {
  constructor() {
    this.cache = new NodeCache({ stdTTL: 600 }); // 10 minutes cache
    this.processingStats = {
      totalRequests: 0,
      successfulTranscriptions: 0,
      failedTranscriptions: 0,
      totalSpeechGeneration: 0,
      averageProcessingTime: 0,
      providerUsage: {
        deepgram: 0,
        twilio: 0,
        elevenlabs: 0,
        fallback: 0
      }
    };
  }

  async processIncomingSpeech(audioUrl, options = {}) {
    const startTime = Date.now();
    this.processingStats.totalRequests++;

    try {
      logger.info('Processing incoming speech', { audioUrl, options });

      // Step 1: Transcribe audio to text
      const transcriptionResult = await speechRecognitionService.transcribeAudio(audioUrl, {
        model: options.sttModel,
        language: options.language || 'en-US',
        enhanced: options.enhancedSTT !== false,
        ...options.sttOptions
      });

      if (!transcriptionResult) {
        throw new Error('Failed to get transcription result');
      }

      // Step 2: Assess transcription quality
      const qualityAssessment = speechRecognitionService.assessTranscriptionQuality(transcriptionResult);

      // Step 3: Update stats
      if (transcriptionResult.confidence > 0) {
        this.processingStats.successfulTranscriptions++;
        this.processingStats.providerUsage[transcriptionResult.provider]++;
      } else {
        this.processingStats.failedTranscriptions++;
      }

      const processingTime = Date.now() - startTime;
      this.updateAverageProcessingTime(processingTime);

      const result = {
        transcription: transcriptionResult,
        quality: qualityAssessment,
        processingTime,
        timestamp: new Date().toISOString(),
        shouldRetry: qualityAssessment.shouldRetry,
        metadata: {
          audioUrl,
          options,
          provider: transcriptionResult.provider
        }
      };

      logger.info('Speech processing completed', {
        text: transcriptionResult.text,
        confidence: transcriptionResult.confidence,
        quality: qualityAssessment.quality,
        processingTime
      });

      return result;

    } catch (error) {
      this.processingStats.failedTranscriptions++;
      logger.error('Error processing incoming speech:', error);
      
      return {
        transcription: {
          text: '',
          confidence: 0,
          provider: 'error',
          error: error.message
        },
        quality: {
          quality: 'error',
          score: 0,
          recommendations: ['Technical error occurred']
        },
        processingTime: Date.now() - startTime,
        timestamp: new Date().toISOString(),
        shouldRetry: true,
        error: error.message
      };
    }
  }

  async generateResponseSpeech(text, options = {}) {
    const startTime = Date.now();
    this.processingStats.totalSpeechGeneration++;

    try {
      logger.info('Generating response speech', { 
        textLength: text.length, 
        options 
      });

      // Generate speech with appropriate service
      const speechResult = await textToSpeechService.generateSpeech(text, {
        voiceId: options.voiceId,
        voice: options.voice || 'alice',
        rate: options.rate,
        pitch: options.pitch,
        volume: options.volume,
        style: options.style,
        enhanced: options.enhancedTTS !== false,
        ...options.ttsOptions
      });

      const processingTime = Date.now() - startTime;
      this.updateAverageProcessingTime(processingTime);

      // Update provider usage stats
      if (speechResult.provider) {
        this.processingStats.providerUsage[speechResult.provider]++;
      }

      const result = {
        speech: speechResult,
        processingTime,
        timestamp: new Date().toISOString(),
        metadata: {
          textLength: text.length,
          options,
          provider: speechResult.provider
        }
      };

      logger.info('Speech generation completed', {
        provider: speechResult.provider,
        processingTime,
        hasAudioUrl: !!speechResult.audioUrl
      });

      return result;

    } catch (error) {
      logger.error('Error generating response speech:', error);
      
      // Return fallback result
      const fallbackResult = await textToSpeechService.generateFallbackTTS(text, options);
      
      return {
        speech: fallbackResult,
        processingTime: Date.now() - startTime,
        timestamp: new Date().toISOString(),
        error: error.message,
        metadata: {
          textLength: text.length,
          options,
          provider: 'fallback'
        }
      };
    }
  }

  async processConversationTurn(audioUrl, responseText, options = {}) {
    try {
      logger.info('Processing complete conversation turn', { audioUrl, responseText });

      // Process incoming speech and generate response in parallel where possible
      const incomingPromise = this.processIncomingSpeech(audioUrl, options);
      
      // Wait for transcription before generating response
      const incomingResult = await incomingPromise;
      
      // Only generate response if transcription was successful enough
      let responseResult = null;
      if (responseText && responseText.trim().length > 0) {
        responseResult = await this.generateResponseSpeech(responseText, options);
      }

      return {
        incoming: incomingResult,
        response: responseResult,
        conversationContext: {
          userInput: incomingResult.transcription.text,
          confidence: incomingResult.transcription.confidence,
          assistantResponse: responseText,
          quality: incomingResult.quality.quality,
          timestamp: new Date().toISOString()
        }
      };

    } catch (error) {
      logger.error('Error processing conversation turn:', error);
      throw error;
    }
  }

  async optimizeForPhoneCall(text, options = {}) {
    // Optimize text for phone conversation
    let optimizedText = text;

    // Remove or replace visual elements
    optimizedText = optimizedText.replace(/\*([^*]+)\*/g, '$1'); // Remove markdown emphasis
    optimizedText = optimizedText.replace(/`([^`]+)`/g, '$1'); // Remove code formatting
    optimizedText = optimizedText.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // Remove markdown links

    // Add phone-appropriate pauses and emphasis
    optimizedText = optimizedText.replace(/\n\n/g, '. '); // Convert paragraph breaks to pauses
    optimizedText = optimizedText.replace(/\n/g, ' '); // Convert line breaks to spaces

    // Ensure sentences are not too long for phone conversation
    const sentences = optimizedText.split(/[.!?]+/).filter(s => s.trim());
    const optimizedSentences = sentences.map(sentence => {
      if (sentence.length > 150) {
        // Break long sentences at commas or conjunctions
        return sentence.replace(/(,\s+(?:and|but|or|however|therefore))/g, '$1.');
      }
      return sentence;
    });

    optimizedText = optimizedSentences.join('. ').trim();

    // Add appropriate ending punctuation
    if (!optimizedText.match(/[.!?]$/)) {
      optimizedText += '.';
    }

    return optimizedText;
  }

  async handleLowQualityAudio(audioUrl, originalResult, options = {}) {
    try {
      logger.info('Handling low quality audio', { 
        audioUrl, 
        originalConfidence: originalResult.transcription.confidence 
      });

      // Try with different STT options
      const retryOptions = {
        ...options,
        sttOptions: {
          ...options.sttOptions,
          model: 'nova-2-general', // Try different model
          smart_format: false,
          profanity_filter: false
        }
      };

      const retryResult = await this.processIncomingSpeech(audioUrl, retryOptions);

      // Return better result if confidence improved
      if (retryResult.transcription.confidence > originalResult.transcription.confidence) {
        logger.info('Retry improved transcription quality', {
          original: originalResult.transcription.confidence,
          retry: retryResult.transcription.confidence
        });
        return retryResult;
      }

      return originalResult;

    } catch (error) {
      logger.error('Error handling low quality audio:', error);
      return originalResult;
    }
  }

  updateAverageProcessingTime(processingTime) {
    const totalRequests = this.processingStats.totalRequests;
    const currentAverage = this.processingStats.averageProcessingTime;
    
    this.processingStats.averageProcessingTime = 
      ((currentAverage * (totalRequests - 1)) + processingTime) / totalRequests;
  }

  getProcessingStats() {
    return {
      ...this.processingStats,
      successRate: this.processingStats.totalRequests > 0 
        ? (this.processingStats.successfulTranscriptions / this.processingStats.totalRequests) * 100 
        : 0,
      cacheStats: this.cache.getStats()
    };
  }

  async getServiceStatus() {
    try {
      const [sttStatus, ttsStatus] = await Promise.all([
        speechRecognitionService.getProviderStatus(),
        textToSpeechService.getProviderStatus()
      ]);

      return {
        speechRecognition: sttStatus,
        textToSpeech: ttsStatus,
        processing: this.getProcessingStats(),
        healthCheck: {
          timestamp: new Date().toISOString(),
          uptime: process.uptime()
        }
      };

    } catch (error) {
      logger.error('Error getting service status:', error);
      return {
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  clearAllCaches() {
    this.cache.flushAll();
    speechRecognitionService.clearCache();
    textToSpeechService.clearCache();
    logger.info('All speech processing caches cleared');
  }

  resetStats() {
    this.processingStats = {
      totalRequests: 0,
      successfulTranscriptions: 0,
      failedTranscriptions: 0,
      totalSpeechGeneration: 0,
      averageProcessingTime: 0,
      providerUsage: {
        deepgram: 0,
        twilio: 0,
        elevenlabs: 0,
        fallback: 0
      }
    };
    logger.info('Speech processing stats reset');
  }
}

module.exports = new SpeechProcessingService();