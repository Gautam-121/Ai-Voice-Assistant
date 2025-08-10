const express = require('express');
const router = express.Router();
const speechProcessingService = require('../services/speechProcessingService');
const voiceProfileService = require('../services/voiceProfileService');
const responseCacheService = require('../services/responseCacheService');
const audioProcessingService = require('../services/audioProcessingService');
const logger = require('../utils/logger');

// Get speech processing system status
router.get('/status', async (req, res) => {
  try {
    const status = await speechProcessingService.getServiceStatus();
    res.json({
      success: true,
      status,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error getting speech processing status:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get processing statistics
router.get('/stats', async (req, res) => {
  try {
    const stats = {
      speechProcessing: speechProcessingService.getProcessingStats(),
      responseCache: responseCacheService.getCacheStats(),
      audioProcessing: audioProcessingService.getProcessingStats()
    };

    res.json({
      success: true,
      stats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error getting speech processing stats:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Voice Profile Management Routes

// Get all voice profiles
router.get('/profiles', async (req, res) => {
  try {
    const profiles = await voiceProfileService.getAllProfiles({
      activeOnly: req.query.activeOnly !== 'false'
    });

    res.json({
      success: true,
      profiles: profiles.map(profile => ({
        id: profile.id,
        name: profile.name,
        description: profile.description,
        provider: profile.provider,
        isDefault: profile.isDefault,
        usageCount: profile.usageCount,
        createdAt: profile.createdAt
      }))
    });
  } catch (error) {
    logger.error('Error getting voice profiles:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get specific voice profile
router.get('/profiles/:identifier', async (req, res) => {
  try {
    const profile = await voiceProfileService.getProfile(req.params.identifier);
    
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: 'Voice profile not found'
      });
    }

    res.json({
      success: true,
      profile: {
        id: profile.id,
        name: profile.name,
        description: profile.description,
        provider: profile.provider,
        voiceSettings: profile.voiceSettings,
        ssmlSettings: profile.ssmlSettings,
        isDefault: profile.isDefault,
        usageCount: profile.usageCount,
        metadata: profile.metadata,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt
      }
    });
  } catch (error) {
    logger.error('Error getting voice profile:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Create new voice profile
router.post('/profiles', async (req, res) => {
  try {
    const validation = await voiceProfileService.validateProfile(req.body);
    
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        errors: validation.errors
      });
    }

    const profile = await voiceProfileService.createProfile(req.body);

    res.status(201).json({
      success: true,
      profile: {
        id: profile.id,
        name: profile.name,
        description: profile.description,
        provider: profile.provider,
        isDefault: profile.isDefault
      }
    });
  } catch (error) {
    logger.error('Error creating voice profile:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Update voice profile
router.put('/profiles/:identifier', async (req, res) => {
  try {
    const profile = await voiceProfileService.updateProfile(req.params.identifier, req.body);

    res.json({
      success: true,
      profile: {
        id: profile.id,
        name: profile.name,
        description: profile.description,
        provider: profile.provider,
        isDefault: profile.isDefault,
        updatedAt: profile.updatedAt
      }
    });
  } catch (error) {
    logger.error('Error updating voice profile:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Test voice profile
router.post('/profiles/:identifier/test', async (req, res) => {
  try {
    const testText = req.body.text || 'Hello, this is a test of the voice profile.';
    const result = await voiceProfileService.testProfile(req.params.identifier, testText);

    res.json({
      success: result.success,
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error testing voice profile:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Set default voice profile
router.post('/profiles/:identifier/default', async (req, res) => {
  try {
    const profile = await voiceProfileService.setDefaultProfile(req.params.identifier);

    res.json({
      success: true,
      message: `${profile.name} set as default voice profile`,
      profile: {
        id: profile.id,
        name: profile.name,
        isDefault: profile.isDefault
      }
    });
  } catch (error) {
    logger.error('Error setting default voice profile:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Response Cache Management Routes

// Get cache statistics
router.get('/cache/stats', async (req, res) => {
  try {
    const stats = responseCacheService.getCacheStats();
    const topResponses = await responseCacheService.getTopCachedResponses(10);

    res.json({
      success: true,
      cache: {
        stats,
        topResponses
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error getting cache stats:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Warm up cache
router.post('/cache/warmup', async (req, res) => {
  try {
    await responseCacheService.warmupCache();

    res.json({
      success: true,
      message: 'Cache warmup initiated',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error warming up cache:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Clear cache
router.delete('/cache', async (req, res) => {
  try {
    const pattern = req.query.pattern;
    await responseCacheService.invalidateCache(pattern);

    res.json({
      success: true,
      message: pattern ? `Cache cleared for pattern: ${pattern}` : 'All caches cleared',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error clearing cache:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Audio Processing Routes

// Process audio file
router.post('/audio/process', async (req, res) => {
  try {
    const { audioUrl, options = {} } = req.body;

    if (!audioUrl) {
      return res.status(400).json({
        success: false,
        error: 'Audio URL is required'
      });
    }

    const result = await audioProcessingService.preprocessAudio(audioUrl, options);

    res.json({
      success: true,
      result,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error processing audio:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get audio processing stats
router.get('/audio/stats', async (req, res) => {
  try {
    const stats = audioProcessingService.getProcessingStats();

    res.json({
      success: true,
      stats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error getting audio processing stats:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Cleanup temporary audio files
router.post('/audio/cleanup', async (req, res) => {
  try {
    const olderThanHours = parseInt(req.body.olderThanHours) || 1;
    await audioProcessingService.cleanup(olderThanHours);

    res.json({
      success: true,
      message: `Cleaned up audio files older than ${olderThanHours} hours`,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error cleaning up audio files:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// System Management Routes

// Clear all caches and reset stats
router.post('/system/reset', async (req, res) => {
  try {
    speechProcessingService.clearAllCaches();
    speechProcessingService.resetStats();
    responseCacheService.resetStats();
    audioProcessingService.resetStats();

    res.json({
      success: true,
      message: 'All speech processing caches cleared and stats reset',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error resetting speech processing system:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;