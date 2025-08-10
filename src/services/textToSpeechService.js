const ElevenLabs = require('elevenlabs-node');
const logger = require('../utils/logger');
const NodeCache = require('node-cache');
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');

class TextToSpeechService {
  constructor() {
    this.elevenLabsClient = null;
    this.cache = new NodeCache({ 
      stdTTL: parseInt(process.env.TTS_CACHE_DURATION) || 3600,
      maxKeys: 1000
    });
    this.tempDir = path.join(process.cwd(), 'temp', 'audio');
    
    this.initializeServices();
    this.ensureTempDirectory();
  }

  async initializeServices() {
    try {
      // Initialize ElevenLabs if API key is provided
      if (process.env.ELEVENLABS_API_KEY) {
        this.elevenLabsClient = new ElevenLabs({
          apiKey: process.env.ELEVENLABS_API_KEY
        });
        logger.info('ElevenLabs client initialized');
      } else {
        logger.warn('ElevenLabs API key not provided, using fallback TTS');
      }
    } catch (error) {
      logger.error('Error initializing TTS services:', error);
    }
  }

  async ensureTempDirectory() {
    try {
      await fs.mkdir(this.tempDir, { recursive: true });
    } catch (error) {
      logger.error('Error creating temp directory:', error);
    }
  }

  async generateSpeech(text, options = {}) {
    if (!text || text.trim().length === 0) {
      throw new Error('Text is required for speech generation');
    }

    const cacheKey = this.generateCacheKey(text, options);
    
    // Check cache first
    const cachedResult = this.cache.get(cacheKey);
    if (cachedResult) {
      logger.info('Using cached TTS result');
      return cachedResult;
    }

    let result = null;

    try {
      // Try ElevenLabs first if available
      if (this.elevenLabsClient && process.env.ENABLE_ENHANCED_TTS === 'true') {
        result = await this.generateWithElevenLabs(text, options);
      } else {
        // Fallback to basic TTS (return text for Twilio to handle)
        result = await this.generateFallbackTTS(text, options);
      }

      if (result) {
        this.cache.set(cacheKey, result);
      }

      return result;

    } catch (error) {
      logger.error('Error in speech generation:', error);
      
      // Return fallback result
      return await this.generateFallbackTTS(text, options);
    }
  }

  async generateWithElevenLabs(text, options = {}) {
    try {
      const voiceId = options.voiceId || process.env.ELEVENLABS_VOICE_ID || 'pNInz6obpgDQGcFmaJgB';
      
      const requestOptions = {
        voice: voiceId,
        text: this.preprocessText(text, options),
        model_id: options.modelId || 'eleven_turbo_v2',
        voice_settings: {
          stability: options.stability || 0.5,
          similarity_boost: options.similarityBoost || 0.75,
          style: options.style || 0.0,
          use_speaker_boost: options.useSpeakerBoost || true
        }
      };

      logger.info('Generating speech with ElevenLabs', { 
        textLength: text.length,
        voiceId,
        modelId: requestOptions.model_id
      });

      const audioBuffer = await this.elevenLabsClient.textToSpeech(requestOptions);
      
      if (!audioBuffer) {
        throw new Error('No audio buffer returned from ElevenLabs');
      }

      // Save to temporary file
      const filename = `${crypto.randomUUID()}.mp3`;
      const filepath = path.join(this.tempDir, filename);
      
      await fs.writeFile(filepath, audioBuffer);

      const result = {
        audioUrl: `/temp/audio/${filename}`,
        localPath: filepath,
        provider: 'elevenlabs',
        voiceId,
        metadata: {
          textLength: text.length,
          voiceSettings: requestOptions.voice_settings,
          modelId: requestOptions.model_id,
          generatedAt: new Date().toISOString()
        }
      };

      logger.info('ElevenLabs speech generation completed', { 
        audioUrl: result.audioUrl,
        size: audioBuffer.length
      });

      return result;

    } catch (error) {
      logger.error('ElevenLabs speech generation failed:', error);
      throw error;
    }
  }

  async generateFallbackTTS(text, options = {}) {
    // Return processed text for Twilio's built-in TTS
    const processedText = this.preprocessText(text, options);
    
    return {
      text: processedText,
      ssml: this.generateSSML(processedText, options),
      provider: 'twilio',
      voice: options.voice || 'alice',
      metadata: {
        textLength: text.length,
        generatedAt: new Date().toISOString()
      }
    };
  }

  preprocessText(text, options = {}) {
    let processedText = text.trim();

    // Handle common pronunciation issues
    const pronunciationMap = {
      'AI': 'A I',
      'API': 'A P I',
      'URL': 'U R L',
      'HTTP': 'H T T P',
      'HTTPS': 'H T T P S',
      'JSON': 'J-SON',
      'CSV': 'C S V',
      'PDF': 'P D F',
      'FAQ': 'F A Q',
      'CEO': 'C E O',
      'CTO': 'C T O',
      'vs': 'versus',
      '&': 'and',
      '@': 'at',
      '#': 'number',
      '%': 'percent'
    };

    // Apply pronunciation corrections
    for (const [key, value] of Object.entries(pronunciationMap)) {
      const regex = new RegExp(`\\b${key}\\b`, 'gi');
      processedText = processedText.replace(regex, value);
    }

    // Handle numbers and currencies
    processedText = this.normalizeNumbers(processedText);
    
    // Remove excessive punctuation
    processedText = processedText.replace(/[.]{2,}/g, '.');
    processedText = processedText.replace(/[!]{2,}/g, '!');
    processedText = processedText.replace(/[?]{2,}/g, '?');

    // Ensure proper sentence ending
    if (!processedText.match(/[.!?]$/)) {
      processedText += '.';
    }

    return processedText;
  }

  normalizeNumbers(text) {
    // Convert phone numbers to spoken format
    text = text.replace(/\b(\d{3})-(\d{3})-(\d{4})\b/g, '$1 $2 $3');
    text = text.replace(/\b(\d{3})\.(\d{3})\.(\d{4})\b/g, '$1 $2 $3');
    
    // Convert currency
    text = text.replace(/\$(\d+)\.(\d{2})/g, '$1 dollars and $2 cents');
    text = text.replace(/\$(\d+)/g, '$1 dollars');
    
    // Convert percentages
    text = text.replace(/(\d+)%/g, '$1 percent');
    
    return text;
  }

  generateSSML(text, options = {}) {
    const voice = options.voice || 'alice';
    const rate = options.rate || 'medium';
    const pitch = options.pitch || 'medium';
    const volume = options.volume || 'medium';

    let ssml = `<speak voice="${voice}">`;
    
    if (rate !== 'medium') {
      ssml += `<prosody rate="${rate}">`;
    }
    
    if (pitch !== 'medium') {
      ssml += `<prosody pitch="${pitch}">`;
    }

    if (volume !== 'medium') {
      ssml += `<prosody volume="${volume}">`;
    }

    // Add pauses for natural speech
    let processedText = text;
    processedText = processedText.replace(/\. /g, '. <break time="500ms"/> ');
    processedText = processedText.replace(/\? /g, '? <break time="500ms"/> ');
    processedText = processedText.replace(/! /g, '! <break time="500ms"/> ');
    processedText = processedText.replace(/, /g, ', <break time="200ms"/> ');

    ssml += processedText;

    // Close prosody tags
    if (volume !== 'medium') ssml += '</prosody>';
    if (pitch !== 'medium') ssml += '</prosody>';
    if (rate !== 'medium') ssml += '</prosody>';
    
    ssml += '</speak>';

    return ssml;
  }

  async getVoices() {
    if (!this.elevenLabsClient) {
      return [];
    }

    try {
      const voices = await this.elevenLabsClient.getVoices();
      return voices.voices || [];
    } catch (error) {
      logger.error('Error getting voices from ElevenLabs:', error);
      return [];
    }
  }

  async cloneVoice(name, files, description = '') {
    if (!this.elevenLabsClient) {
      throw new Error('ElevenLabs client not available');
    }

    try {
      const result = await this.elevenLabsClient.voiceCloning({
        name,
        files,
        description
      });

      logger.info('Voice cloned successfully', { voiceId: result.voice_id, name });
      return result;

    } catch (error) {
      logger.error('Error cloning voice:', error);
      throw error;
    }
  }

  generateCacheKey(text, options) {
    const keyData = JSON.stringify({ text, options });
    return crypto.createHash('md5').update(keyData).digest('hex');
  }

  async cleanupTempFiles(maxAge = 3600000) { // 1 hour default
    try {
      const files = await fs.readdir(this.tempDir);
      const now = Date.now();

      for (const file of files) {
        const filePath = path.join(this.tempDir, file);
        const stats = await fs.stat(filePath);
        
        if (now - stats.mtime.getTime() > maxAge) {
          await fs.unlink(filePath);
          logger.debug(`Cleaned up temp file: ${file}`);
        }
      }
    } catch (error) {
      logger.error('Error cleaning up temp files:', error);
    }
  }

  async getProviderStatus() {
    const status = {
      elevenlabs: {
        available: !!this.elevenLabsClient,
        enabled: process.env.ENABLE_ENHANCED_TTS === 'true'
      },
      cache: {
        keys: this.cache.keys().length,
        stats: this.cache.getStats()
      },
      tempDirectory: {
        path: this.tempDir,
        exists: await fs.access(this.tempDir).then(() => true).catch(() => false)
      }
    };

    if (this.elevenLabsClient) {
      try {
        const voices = await this.getVoices();
        status.elevenlabs.voiceCount = voices.length;
      } catch (error) {
        status.elevenlabs.error = error.message;
      }
    }

    return status;
  }

  clearCache() {
    this.cache.flushAll();
    logger.info('TTS cache cleared');
  }
}

module.exports = new TextToSpeechService();