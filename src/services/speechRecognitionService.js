const { createClient } = require('@deepgram/sdk');
const logger = require('../utils/logger');
const NodeCache = require('node-cache');

class SpeechRecognitionService {
  constructor() {
    this.deepgramClient = null;
    this.cache = new NodeCache({ stdTTL: 300 }); // 5 minutes cache
    this.confidenceThreshold = parseFloat(process.env.SPEECH_CONFIDENCE_THRESHOLD) || 0.7;
    
    this.initializeServices();
  }

  initializeServices() {
    try {
      // Initialize Deepgram if API key is provided
      if (process.env.DEEPGRAM_API_KEY) {
        this.deepgramClient = createClient(process.env.DEEPGRAM_API_KEY);
        logger.info('Deepgram client initialized');
      } else {
        logger.warn('Deepgram API key not provided, falling back to Twilio STT');
      }
    } catch (error) {
      logger.error('Error initializing speech recognition services:', error);
    }
  }

  async transcribeAudio(audioUrl, options = {}) {
    const cacheKey = `transcript:${this.generateCacheKey(audioUrl, options)}`;
    
    // Check cache first
    const cachedResult = this.cache.get(cacheKey);
    if (cachedResult) {
      logger.info('Using cached transcription result');
      return cachedResult;
    }

    let result = null;

    try {
      // Try Deepgram first if available
      if (this.deepgramClient && process.env.ENABLE_ADVANCED_STT === 'true') {
        result = await this.transcribeWithDeepgram(audioUrl, options);
        
        if (result && result.confidence >= this.confidenceThreshold) {
          this.cache.set(cacheKey, result);
          return result;
        }
      }

      // Fallback to basic processing or return low-confidence result
      if (!result) {
        result = {
          text: '',
          confidence: 0,
          provider: 'fallback',
          error: 'No transcription services available'
        };
      }

      return result;

    } catch (error) {
      logger.error('Error in speech transcription:', error);
      return {
        text: '',
        confidence: 0,
        provider: 'error',
        error: error.message
      };
    }
  }

  async transcribeWithDeepgram(audioUrl, options = {}) {
    try {
      const transcriptionOptions = {
        model: options.model || 'nova-2-phonecall',
        language: options.language || 'en-US',
        smart_format: true,
        punctuate: true,
        diarize: false,
        numerals: true,
        profanity_filter: false,
        redact: false,
        utterances: true,
        utt_split: 0.8,
        ...options.deepgramOptions
      };

      logger.info('Starting Deepgram transcription', { audioUrl, options: transcriptionOptions });

      const { result, error } = await this.deepgramClient.listen.prerecorded.transcribeUrl(
        { url: audioUrl },
        transcriptionOptions
      );

      if (error) {
        throw new Error(`Deepgram error: ${error.message}`);
      }

      const channel = result.results?.channels?.[0];
      if (!channel || !channel.alternatives || channel.alternatives.length === 0) {
        return {
          text: '',
          confidence: 0,
          provider: 'deepgram',
          metadata: result.metadata
        };
      }

      const alternative = channel.alternatives[0];
      const transcript = alternative.transcript || '';
      const confidence = alternative.confidence || 0;

      // Extract additional metadata
      const words = alternative.words || [];
      const utterances = channel.search || [];

      logger.info('Deepgram transcription completed', { 
        text: transcript, 
        confidence,
        wordCount: words.length
      });

      return {
        text: transcript,
        confidence,
        provider: 'deepgram',
        words,
        utterances,
        metadata: {
          duration: result.metadata?.duration,
          channels: result.metadata?.channels,
          created: result.metadata?.created,
          modelInfo: result.metadata?.model_info
        }
      };

    } catch (error) {
      logger.error('Deepgram transcription failed:', error);
      throw error;
    }
  }

  async transcribeStreamWithDeepgram(audioStream, options = {}) {
    if (!this.deepgramClient) {
      throw new Error('Deepgram client not initialized');
    }

    try {
      const transcriptionOptions = {
        model: options.model || 'nova-2-phonecall',
        language: options.language || 'en-US',
        smart_format: true,
        interim_results: true,
        endpointing: 300,
        vad_events: true,
        ...options.deepgramOptions
      };

      const connection = this.deepgramClient.listen.live(transcriptionOptions);
      
      return new Promise((resolve, reject) => {
        let finalTranscript = '';
        let confidence = 0;
        let isFinalized = false;

        connection.on('open', () => {
          logger.info('Deepgram streaming connection opened');
        });

        connection.on('Results', (data) => {
          const result = data.channel?.alternatives?.[0];
          if (result) {
            if (result.transcript && result.transcript.trim() !== '') {
              if (data.is_final) {
                finalTranscript = result.transcript;
                confidence = result.confidence || 0;
                isFinalized = true;
              }
            }
          }
        });

        connection.on('close', () => {
          logger.info('Deepgram streaming connection closed');
          if (isFinalized) {
            resolve({
              text: finalTranscript,
              confidence,
              provider: 'deepgram-stream'
            });
          } else {
            resolve({
              text: '',
              confidence: 0,
              provider: 'deepgram-stream',
              error: 'No final transcript received'
            });
          }
        });

        connection.on('error', (error) => {
          logger.error('Deepgram streaming error:', error);
          reject(error);
        });

        // Send audio data
        audioStream.on('data', (chunk) => {
          if (connection.getReadyState() === 1) {
            connection.send(chunk);
          }
        });

        audioStream.on('end', () => {
          connection.finish();
        });

        // Timeout protection
        setTimeout(() => {
          if (!isFinalized) {
            connection.finish();
            resolve({
              text: finalTranscript || '',
              confidence: confidence,
              provider: 'deepgram-stream',
              error: 'Timeout reached'
            });
          }
        }, 30000); // 30 second timeout
      });

    } catch (error) {
      logger.error('Deepgram streaming transcription failed:', error);
      throw error;
    }
  }

  assessTranscriptionQuality(result) {
    if (!result || typeof result.confidence !== 'number') {
      return { quality: 'poor', score: 0, recommendations: ['Invalid transcription result'] };
    }

    const confidence = result.confidence;
    const text = result.text || '';
    const wordCount = text.split(' ').filter(word => word.length > 0).length;
    
    let quality = 'poor';
    let score = confidence;
    const recommendations = [];

    // Confidence-based assessment
    if (confidence >= 0.9) {
      quality = 'excellent';
    } else if (confidence >= 0.8) {
      quality = 'good';
    } else if (confidence >= 0.7) {
      quality = 'fair';
    } else if (confidence >= 0.5) {
      quality = 'poor';
      recommendations.push('Consider asking user to repeat');
    } else {
      quality = 'very_poor';
      recommendations.push('Ask user to speak more clearly');
      recommendations.push('Check for background noise');
    }

    // Additional quality factors
    if (wordCount === 0) {
      quality = 'very_poor';
      score = 0;
      recommendations.push('No speech detected');
    } else if (wordCount < 3 && confidence < 0.8) {
      recommendations.push('Very short utterance, may be incomplete');
    }

    // Check for common transcription issues
    if (text.includes('[inaudible]') || text.includes('[unclear]')) {
      recommendations.push('Audio quality issues detected');
    }

    return {
      quality,
      score,
      wordCount,
      recommendations,
      shouldRetry: quality === 'very_poor' || (quality === 'poor' && wordCount === 0)
    };
  }

  generateCacheKey(audioUrl, options) {
    const crypto = require('crypto');
    const keyData = JSON.stringify({ audioUrl, options });
    return crypto.createHash('md5').update(keyData).digest('hex');
  }

  async getProviderStatus() {
    const status = {
      deepgram: {
        available: !!this.deepgramClient,
        enabled: process.env.ENABLE_ADVANCED_STT === 'true'
      },
      cache: {
        keys: this.cache.keys().length,
        stats: this.cache.getStats()
      }
    };

    return status;
  }

  clearCache() {
    this.cache.flushAll();
    logger.info('Speech recognition cache cleared');
  }
}

module.exports = new SpeechRecognitionService();