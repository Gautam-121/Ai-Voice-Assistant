const { VoiceProfile } = require('../models');
const logger = require('../utils/logger');
const textToSpeechService = require('./textToSpeechService');
const ssmlService = require('./ssmlService');

class VoiceProfileService {
  constructor() {
    this.defaultProfiles = this.getDefaultProfiles();
    this.initializeDefaultProfiles();
  }

  async initializeDefaultProfiles() {
    try {
      // Sync with force: false to avoid dropping existing tables
      await VoiceProfile.sync({ force: false });

      // Create default profiles if they don't exist
      for (const profile of this.defaultProfiles) {
        const exists = await VoiceProfile.findOne({ where: { name: profile.name } });
        if (!exists) {
          await VoiceProfile.create(profile);
          logger.info(`Created default voice profile: ${profile.name}`);
        }
      }

      // Ensure at least one default profile exists
      const defaultProfile = await VoiceProfile.findOne({ where: { isDefault: true } });
      if (!defaultProfile) {
        const firstProfile = await VoiceProfile.findOne();
        if (firstProfile) {
          await firstProfile.update({ isDefault: true });
          logger.info(`Set ${firstProfile.name} as default voice profile`);
        }
      }

    } catch (error) {
      logger.error('Error initializing default voice profiles:', error);
    }
  }

  getDefaultProfiles() {
    return [
      {
        name: 'Friendly Assistant',
        description: 'Warm, friendly voice for general assistance',
        provider: 'twilio',
        voiceId: 'alice',
        voiceSettings: {
          voice: 'alice',
          rate: '105%',
          pitch: '+5%',
          volume: 'medium'
        },
        ssmlSettings: {
          emotion: 'friendly',
          addPauses: true,
          emphasizeWords: ['hello', 'welcome', 'help', 'please', 'thank you'],
          breakAfterSentences: true
        },
        isDefault: true
      },
      {
        name: 'Professional Support',
        description: 'Professional, clear voice for business contexts',
        provider: 'twilio',
        voiceId: 'Polly.Joanna',
        voiceSettings: {
          voice: 'Polly.Joanna',
          rate: '100%',
          pitch: 'medium',
          volume: 'medium'
        },
        ssmlSettings: {
          emotion: 'professional',
          addPauses: true,
          emphasizeWords: ['important', 'please', 'confirm'],
          breakAfterSentences: true
        }
      },
      {
        name: 'Calm Support',
        description: 'Calm, soothing voice for sensitive situations',
        provider: 'twilio',
        voiceId: 'Polly.Amy',
        voiceSettings: {
          voice: 'Polly.Amy',
          rate: '90%',
          pitch: '-5%',
          volume: '-2dB'
        },
        ssmlSettings: {
          emotion: 'calm',
          addPauses: true,
          emphasizeWords: ['sorry', 'understand', 'help'],
          breakAfterSentences: true,
          rate: '90%'
        }
      },
      {
        name: 'Energetic Helper',
        description: 'Upbeat, energetic voice for positive interactions',
        provider: 'twilio',
        voiceId: 'Polly.Kimberly',
        voiceSettings: {
          voice: 'Polly.Kimberly',
          rate: '110%',
          pitch: '+10%',
          volume: '+3dB'
        },
        ssmlSettings: {
          emotion: 'excited',
          addPauses: true,
          emphasizeWords: ['great', 'wonderful', 'excellent', 'awesome'],
          breakAfterSentences: true
        }
      }
    ];
  }

  async createProfile(profileData) {
    try {
      // Validate required fields
      if (!profileData.name || !profileData.provider) {
        throw new Error('Name and provider are required');
      }

      // Check if name already exists
      const existing = await VoiceProfile.findOne({ where: { name: profileData.name } });
      if (existing) {
        throw new Error(`Voice profile with name '${profileData.name}' already exists`);
      }

      // If this is set as default, unset other defaults
      if (profileData.isDefault) {
        await VoiceProfile.update({ isDefault: false }, { where: { isDefault: true } });
      }

      const profile = await VoiceProfile.create({
        ...profileData,
        voiceSettings: profileData.voiceSettings || {},
        ssmlSettings: profileData.ssmlSettings || {},
        metadata: profileData.metadata || {}
      });

      logger.info(`Created voice profile: ${profile.name}`);
      return profile;

    } catch (error) {
      logger.error('Error creating voice profile:', error);
      throw error;
    }
  }

  async getProfile(identifier) {
    try {
      let profile;

      // Try to find by ID first, then by name
      if (identifier.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)) {
        profile = await VoiceProfile.findByPk(identifier);
      } else {
        profile = await VoiceProfile.findOne({ where: { name: identifier } });
      }

      return profile;

    } catch (error) {
      logger.error('Error getting voice profile:', error);
      return null;
    }
  }

  async getDefaultProfile() {
    try {
      const profile = await VoiceProfile.findOne({ where: { isDefault: true, isActive: true } });
      
      if (!profile) {
        // Return first active profile if no default is set
        return await VoiceProfile.findOne({ where: { isActive: true } });
      }

      return profile;

    } catch (error) {
      logger.error('Error getting default voice profile:', error);
      return null;
    }
  }

  async getAllProfiles(options = {}) {
    try {
      const whereClause = {};
      
      if (options.activeOnly !== false) {
        whereClause.isActive = true;
      }

      if (options.provider) {
        whereClause.provider = options.provider;
      }

      const profiles = await VoiceProfile.findAll({
        where: whereClause,
        order: [
          ['isDefault', 'DESC'],
          ['usageCount', 'DESC'],
          ['name', 'ASC']
        ]
      });

      return profiles;

    } catch (error) {
      logger.error('Error getting voice profiles:', error);
      return [];
    }
  }

  async updateProfile(identifier, updates) {
    try {
      const profile = await this.getProfile(identifier);
      if (!profile) {
        throw new Error('Voice profile not found');
      }

      // If setting as default, unset other defaults
      if (updates.isDefault) {
        await VoiceProfile.update({ isDefault: false }, { where: { isDefault: true } });
      }

      await profile.update(updates);
      logger.info(`Updated voice profile: ${profile.name}`);
      
      return profile;

    } catch (error) {
      logger.error('Error updating voice profile:', error);
      throw error;
    }
  }

  async deleteProfile(identifier) {
    try {
      const profile = await this.getProfile(identifier);
      if (!profile) {
        throw new Error('Voice profile not found');
      }

      if (profile.isDefault) {
        throw new Error('Cannot delete the default voice profile');
      }

      await profile.destroy();
      logger.info(`Deleted voice profile: ${profile.name}`);
      
      return true;

    } catch (error) {
      logger.error('Error deleting voice profile:', error);
      throw error;
    }
  }

  async setDefaultProfile(identifier) {
    try {
      const profile = await this.getProfile(identifier);
      if (!profile) {
        throw new Error('Voice profile not found');
      }

      // Unset current default
      await VoiceProfile.update({ isDefault: false }, { where: { isDefault: true } });
      
      // Set new default
      await profile.update({ isDefault: true, isActive: true });
      
      logger.info(`Set default voice profile: ${profile.name}`);
      return profile;

    } catch (error) {
      logger.error('Error setting default voice profile:', error);
      throw error;
    }
  }

  async generateSpeechWithProfile(text, profileIdentifier, options = {}) {
    try {
      const profile = profileIdentifier 
        ? await this.getProfile(profileIdentifier)
        : await this.getDefaultProfile();

      if (!profile) {
        throw new Error('Voice profile not found');
      }

      // Increment usage count
      await profile.increment('usageCount');

      // Merge profile settings with options
      const mergedOptions = {
        ...profile.voiceSettings,
        ...options,
        profileId: profile.id,
        profileName: profile.name
      };

      // Generate SSML if enabled
      let processedText = text;
      if (profile.ssmlSettings && Object.keys(profile.ssmlSettings).length > 0) {
        const ssmlOptions = {
          ...profile.ssmlSettings,
          ...options.ssmlOptions
        };

        if (options.conversationContext) {
          processedText = ssmlService.createConversationalSSML(text, options.conversationContext);
        } else {
          processedText = ssmlService.generateAdvancedSSML(text, ssmlOptions);
        }
        
        // Optimize for phone if needed
        if (options.optimizeForPhone !== false) {
          processedText = ssmlService.optimizeForPhoneCall(processedText);
        }
      }

      // Generate speech using the appropriate service
      const result = await textToSpeechService.generateSpeech(processedText, mergedOptions);

      return {
        ...result,
        profile: {
          id: profile.id,
          name: profile.name,
          provider: profile.provider
        },
        ssmlUsed: processedText !== text,
        originalText: text,
        processedText
      };

    } catch (error) {
      logger.error('Error generating speech with profile:', error);
      throw error;
    }
  }

  async testProfile(identifier, testText = 'Hello, this is a test of the voice profile.') {
    try {
      const result = await this.generateSpeechWithProfile(testText, identifier, {
        test: true
      });

      return {
        success: true,
        profile: result.profile,
        audioUrl: result.audioUrl,
        provider: result.provider,
        testText
      };

    } catch (error) {
      logger.error('Error testing voice profile:', error);
      return {
        success: false,
        error: error.message,
        testText
      };
    }
  }

  async cloneProfile(sourceIdentifier, newName, customizations = {}) {
    try {
      const sourceProfile = await this.getProfile(sourceIdentifier);
      if (!sourceProfile) {
        throw new Error('Source voice profile not found');
      }

      const cloneData = {
        name: newName,
        description: `Cloned from ${sourceProfile.name}`,
        provider: sourceProfile.provider,
        voiceId: sourceProfile.voiceId,
        voiceSettings: { ...sourceProfile.voiceSettings, ...customizations.voiceSettings },
        ssmlSettings: { ...sourceProfile.ssmlSettings, ...customizations.ssmlSettings },
        isDefault: false,
        metadata: {
          ...sourceProfile.metadata,
          clonedFrom: sourceProfile.id,
          clonedAt: new Date().toISOString(),
          ...customizations.metadata
        }
      };

      return await this.createProfile(cloneData);

    } catch (error) {
      logger.error('Error cloning voice profile:', error);
      throw error;
    }
  }

  async getProfileAnalytics(identifier) {
    try {
      const profile = await this.getProfile(identifier);
      if (!profile) {
        throw new Error('Voice profile not found');
      }

      // Get usage analytics (this would be enhanced with actual usage tracking)
      const analytics = {
        profile: {
          id: profile.id,
          name: profile.name,
          provider: profile.provider,
          isDefault: profile.isDefault
        },
        usage: {
          totalUsage: profile.usageCount,
          lastUsed: profile.updatedAt
        },
        settings: {
          voiceSettings: profile.voiceSettings,
          ssmlSettings: profile.ssmlSettings
        },
        metadata: profile.metadata
      };

      return analytics;

    } catch (error) {
      logger.error('Error getting profile analytics:', error);
      throw error;
    }
  }

  async validateProfile(profileData) {
    const errors = [];

    if (!profileData.name || profileData.name.trim().length === 0) {
      errors.push('Profile name is required');
    }

    if (!profileData.provider) {
      errors.push('Provider is required');
    } else if (!['twilio', 'elevenlabs', 'google', 'custom'].includes(profileData.provider)) {
      errors.push('Invalid provider');
    }

    if (profileData.provider === 'elevenlabs' && !profileData.voiceId) {
      errors.push('Voice ID is required for ElevenLabs provider');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

module.exports = new VoiceProfileService();