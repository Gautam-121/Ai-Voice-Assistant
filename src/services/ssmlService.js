const logger = require('../utils/logger');

class SSMLService {
  constructor() {
    this.defaultVoice = 'alice';
    this.supportedVoices = [
      'alice', 'man', 'woman', 'Polly.Joanna', 'Polly.Matthew', 'Polly.Amy',
      'Polly.Brian', 'Polly.Emma', 'Polly.Ivy', 'Polly.Justin', 'Polly.Kendra',
      'Polly.Kimberly', 'Polly.Salli'
    ];
    
    // Emotion mapping for natural speech patterns
    this.emotionMappings = {
      happy: { rate: '110%', pitch: '+10%', volume: '+3dB' },
      sad: { rate: '90%', pitch: '-10%', volume: '-3dB' },
      excited: { rate: '120%', pitch: '+15%', volume: '+5dB' },
      calm: { rate: '95%', pitch: 'medium', volume: 'medium' },
      urgent: { rate: '115%', pitch: '+5%', volume: '+3dB' },
      friendly: { rate: '105%', pitch: '+5%', volume: 'medium' },
      professional: { rate: '100%', pitch: 'medium', volume: 'medium' }
    };
  }

  generateAdvancedSSML(text, options = {}) {
    try {
      const {
        voice = this.defaultVoice,
        emotion = 'friendly',
        rate = 'medium',
        pitch = 'medium',
        volume = 'medium',
        addPauses = true,
        emphasizeWords = [],
        customPronunciations = {},
        breakAfterSentences = true
      } = options;

      let ssml = `<speak>`;

      // Apply voice if supported
      if (this.supportedVoices.includes(voice)) {
        ssml = `<speak voice="${voice}">`;
      }

      // Apply emotion-based prosody
      const emotionSettings = this.emotionMappings[emotion] || this.emotionMappings.friendly;
      const finalRate = rate !== 'medium' ? rate : emotionSettings.rate;
      const finalPitch = pitch !== 'medium' ? pitch : emotionSettings.pitch;
      const finalVolume = volume !== 'medium' ? volume : emotionSettings.volume;

      ssml += `<prosody rate="${finalRate}" pitch="${finalPitch}" volume="${finalVolume}">`;

      // Process the text
      let processedText = this.processTextForSSML(text, {
        addPauses,
        emphasizeWords,
        customPronunciations,
        breakAfterSentences
      });

      ssml += processedText;
      ssml += '</prosody>';
      ssml += '</speak>';

      logger.debug('Generated SSML', { 
        originalLength: text.length, 
        ssmlLength: ssml.length,
        emotion,
        voice
      });

      return ssml;

    } catch (error) {
      logger.error('Error generating SSML:', error);
      // Return simple fallback
      return `<speak>${this.sanitizeText(text)}</speak>`;
    }
  }

  processTextForSSML(text, options = {}) {
    let processed = text;

    // Apply custom pronunciations
    if (options.customPronunciations) {
      for (const [word, pronunciation] of Object.entries(options.customPronunciations)) {
        const regex = new RegExp(`\\b${this.escapeRegex(word)}\\b`, 'gi');
        processed = processed.replace(regex, `<phoneme alphabet="ipa" ph="${pronunciation}">${word}</phoneme>`);
      }
    }

    // Emphasize specific words
    if (options.emphasizeWords && options.emphasizeWords.length > 0) {
      for (const word of options.emphasizeWords) {
        const regex = new RegExp(`\\b${this.escapeRegex(word)}\\b`, 'gi');
        processed = processed.replace(regex, `<emphasis level="strong">${word}</emphasis>`);
      }
    }

    // Add natural pauses
    if (options.addPauses) {
      processed = this.addNaturalPauses(processed);
    }

    // Add breaks after sentences
    if (options.breakAfterSentences) {
      processed = processed.replace(/([.!?])\s+/g, '$1 <break time="500ms"/> ');
    }

    // Handle special formatting
    processed = this.handleSpecialFormatting(processed);

    return this.sanitizeText(processed);
  }

  addNaturalPauses(text) {
    let processed = text;

    // Add pauses after commas
    processed = processed.replace(/, /g, ', <break time="200ms"/> ');

    // Add pauses after colons
    processed = processed.replace(/: /g, ': <break time="300ms"/> ');

    // Add pauses after semicolons
    processed = processed.replace(/; /g, '; <break time="400ms"/> ');

    // Add pauses before "and" in lists
    processed = processed.replace(/, and /g, ', <break time="150ms"/> and ');

    // Add pauses before "but"
    processed = processed.replace(/ but /g, ' <break time="200ms"/> but ');

    // Add pauses before "however"
    processed = processed.replace(/ however /g, ' <break time="300ms"/> however ');

    // Add pauses around parenthetical information
    processed = processed.replace(/\(([^)]+)\)/g, '<break time="200ms"/> ($1) <break time="200ms"/>');

    return processed;
  }

  handleSpecialFormatting(text) {
    let processed = text;

    // Handle phone numbers
    processed = processed.replace(/(\d{3})-(\d{3})-(\d{4})/g, 
      '<say-as interpret-as="telephone">$1$2$3</say-as>');

    // Handle dates (MM/DD/YYYY format)
    processed = processed.replace(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g, 
      '<say-as interpret-as="date" format="mdy">$1/$2/$3</say-as>');

    // Handle currency
    processed = processed.replace(/\$(\d+)\.(\d{2})/g, 
      '<say-as interpret-as="currency">$1.$2</say-as>');
    processed = processed.replace(/\$(\d+)/g, 
      '<say-as interpret-as="currency">$1</say-as>');

    // Handle percentages
    processed = processed.replace(/(\d+)%/g, 
      '<say-as interpret-as="unit">$1%</say-as>');

    // Handle ordinals (1st, 2nd, 3rd, etc.)
    processed = processed.replace(/(\d+)(st|nd|rd|th)\b/g, 
      '<say-as interpret-as="ordinal">$1</say-as>');

    // Handle time (24-hour format)
    processed = processed.replace(/(\d{1,2}):(\d{2})/g, 
      '<say-as interpret-as="time" format="hms12">$1:$2</say-as>');

    // Handle email addresses (read as characters)
    processed = processed.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, 
      '<say-as interpret-as="characters">$1</say-as>');

    // Handle URLs (read as characters but simplified)
    processed = processed.replace(/https?:\/\/([a-zA-Z0-9.-]+)/g, 
      'website <say-as interpret-as="characters">$1</say-as>');

    return processed;
  }

  generateEmotionalResponse(text, emotion, intensity = 'medium') {
    const emotionOptions = {
      emotion,
      emphasizeWords: this.getEmotionWords(emotion),
      addPauses: true,
      breakAfterSentences: true
    };

    // Adjust intensity
    if (intensity === 'high') {
      emotionOptions.rate = emotion === 'excited' ? '125%' : '110%';
      emotionOptions.volume = '+5dB';
    } else if (intensity === 'low') {
      emotionOptions.rate = '95%';
      emotionOptions.volume = '-2dB';
    }

    return this.generateAdvancedSSML(text, emotionOptions);
  }

  getEmotionWords(emotion) {
    const emotionWordMap = {
      happy: ['great', 'wonderful', 'excellent', 'fantastic', 'amazing'],
      sad: ['sorry', 'unfortunately', 'regret', 'apologize'],
      excited: ['wow', 'incredible', 'awesome', 'fantastic', 'amazing'],
      urgent: ['important', 'immediately', 'urgent', 'quickly', 'now'],
      friendly: ['welcome', 'hello', 'please', 'thank you', 'help']
    };

    return emotionWordMap[emotion] || [];
  }

  createConversationalSSML(text, conversationContext = {}) {
    const {
      isGreeting = false,
      isClosing = false,
      isQuestion = false,
      isError = false,
      previousTopic = null,
      userEmotion = 'neutral'
    } = conversationContext;

    let emotion = 'friendly';
    let options = {
      addPauses: true,
      breakAfterSentences: true
    };

    // Adjust based on conversation context
    if (isGreeting) {
      emotion = 'happy';
      options.emphasizeWords = ['hello', 'welcome', 'hi'];
    } else if (isClosing) {
      emotion = 'friendly';
      options.emphasizeWords = ['goodbye', 'thanks', 'thank you'];
      options.rate = '95%'; // Slightly slower for farewell
    } else if (isQuestion) {
      emotion = 'friendly';
      // Add rising intonation for questions
      options.pitch = '+5%';
    } else if (isError) {
      emotion = 'calm';
      options.emphasizeWords = ['sorry', 'apologize'];
      options.rate = '90%'; // Slower for apologies
    }

    // Respond to user emotion
    if (userEmotion === 'frustrated') {
      emotion = 'calm';
      options.rate = '90%';
      options.volume = '-2dB';
    } else if (userEmotion === 'happy') {
      emotion = 'happy';
    }

    return this.generateAdvancedSSML(text, { emotion, ...options });
  }

  optimizeForPhoneCall(ssml) {
    // Remove or simplify elements that don't work well over phone
    let optimized = ssml;

    // Simplify complex prosody
    optimized = optimized.replace(/<prosody[^>]*rate="([^"]*)"[^>]*>/g, '<prosody rate="$1">');
    
    // Remove unsupported elements for phone calls
    optimized = optimized.replace(/<audio[^>]*>.*?<\/audio>/g, '');
    optimized = optimized.replace(/<mark[^>]*\/>/g, '');
    
    // Ensure breaks are reasonable for phone quality
    optimized = optimized.replace(/time="(\d+)ms"/g, (match, ms) => {
      const time = parseInt(ms);
      if (time > 1000) return 'time="1000ms"'; // Cap at 1 second
      if (time < 100) return 'time="100ms"';   // Minimum 100ms
      return match;
    });

    return optimized;
  }

  sanitizeText(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
      // But preserve SSML tags
      .replace(/&lt;(\/?(?:speak|voice|prosody|break|emphasis|say-as|phoneme|audio|mark)[^&]*)&gt;/g, '<$1>');
  }

  escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  validateSSML(ssml) {
    try {
      // Basic SSML structure validation
      const openingTags = (ssml.match(/<[^\/][^>]*>/g) || []).length;
      const closingTags = (ssml.match(/<\/[^>]*>/g) || []).length;
      const selfClosingTags = (ssml.match(/<[^>]*\/>/g) || []).length;

      // Check if tags are balanced (accounting for self-closing tags)
      const expectedClosingTags = openingTags - selfClosingTags;
      
      if (closingTags !== expectedClosingTags) {
        logger.warn('SSML tags may not be properly balanced', { 
          openingTags, 
          closingTags, 
          selfClosingTags 
        });
      }

      return {
        valid: true,
        warnings: closingTags !== expectedClosingTags ? ['Unbalanced tags detected'] : []
      };

    } catch (error) {
      logger.error('Error validating SSML:', error);
      return {
        valid: false,
        error: error.message
      };
    }
  }
}

module.exports = new SSMLService();