const express = require('express');
const router = express.Router();
const campaignManagementService = require('../services/campaignManagementService');
const outboundCallEngine = require('../services/outboundCallEngine');
const logger = require('../utils/logger');

// Middleware to validate campaign operations
const validateCampaignAccess = (req, res, next) => {
  // In production, add proper authentication and authorization
  req.user = { id: 'system', role: 'admin' }; // Mock user
  next();
};

router.use(validateCampaignAccess);

// Get all campaigns
router.get('/', async (req, res) => {
  try {
    const filters = {
      status: req.query.status,
      type: req.query.type,
      createdBy: req.query.createdBy,
      dateRange: req.query.startDate && req.query.endDate ? {
        start: new Date(req.query.startDate),
        end: new Date(req.query.endDate)
      } : null
    };

    const pagination = {
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 20
    };

    const result = await campaignManagementService.getCampaignList(filters, pagination);
    
    res.json({
      success: true,
      data: result
    });

  } catch (error) {
    logger.error('Error getting campaigns:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Get campaign details
router.get('/:id', async (req, res) => {
  try {
    const includeContacts = req.query.includeContacts === 'true';
    const campaign = await campaignManagementService.getCampaignDetails(req.params.id, includeContacts);
    
    res.json({
      success: true,
      data: campaign
    });

  } catch (error) {
    logger.error('Error getting campaign details:', error);
    res.status(404).json({
      success: false,
      error: error.message
    });
  }
});

// Create new campaign
router.post('/', async (req, res) => {
  try {
    const campaign = await campaignManagementService.createCampaign(req.body, req.user.id);
    
    res.status(201).json({
      success: true,
      data: campaign
    });

  } catch (error) {
    logger.error('Error creating campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Update campaign
router.put('/:id', async (req, res) => {
  try {
    const campaign = await campaignManagementService.updateCampaign(req.params.id, req.body, req.user.id);
    
    res.json({
      success: true,
      data: campaign
    });

  } catch (error) {
    logger.error('Error updating campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Delete campaign
router.delete('/:id', async (req, res) => {
  try {
    await campaignManagementService.deleteCampaign(req.params.id);
    
    res.json({
      success: true,
      message: 'Campaign deleted successfully'
    });

  } catch (error) {
    logger.error('Error deleting campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Start campaign
router.post('/:id/start', async (req, res) => {
  try {
    const campaign = await campaignManagementService.startCampaign(req.params.id);
    
    res.json({
      success: true,
      data: campaign,
      message: 'Campaign started successfully'
    });

  } catch (error) {
    logger.error('Error starting campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Pause campaign
router.post('/:id/pause', async (req, res) => {
  try {
    const campaign = await campaignManagementService.pauseCampaign(req.params.id);
    
    res.json({
      success: true,
      data: campaign,
      message: 'Campaign paused successfully'
    });

  } catch (error) {
    logger.error('Error pausing campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Stop campaign
router.post('/:id/stop', async (req, res) => {
  try {
    const campaign = await campaignManagementService.stopCampaign(req.params.id);
    
    res.json({
      success: true,
      data: campaign,
      message: 'Campaign stopped successfully'
    });

  } catch (error) {
    logger.error('Error stopping campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Duplicate campaign
router.post('/:id/duplicate', async (req, res) => {
  try {
    const { name } = req.body;
    const campaign = await campaignManagementService.duplicateCampaign(req.params.id, name, req.user.id);
    
    res.status(201).json({
      success: true,
      data: campaign,
      message: 'Campaign duplicated successfully'
    });

  } catch (error) {
    logger.error('Error duplicating campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Add contacts to campaign
router.post('/:id/contacts', async (req, res) => {
  try {
    const { contacts } = req.body;
    
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Contacts array is required and must not be empty'
      });
    }

    const result = await campaignManagementService.addContactsToCampaign(req.params.id, contacts, req.user.id);
    
    res.json({
      success: true,
      data: result,
      message: `${result.addedCount} contacts added successfully`
    });

  } catch (error) {
    logger.error('Error adding contacts to campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Remove contacts from campaign
router.delete('/:id/contacts', async (req, res) => {
  try {
    const { contactIds } = req.body;
    
    if (!Array.isArray(contactIds) || contactIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Contact IDs array is required and must not be empty'
      });
    }

    const removedCount = await campaignManagementService.removeContactsFromCampaign(req.params.id, contactIds);
    
    res.json({
      success: true,
      data: { removedCount },
      message: `${removedCount} contacts removed successfully`
    });

  } catch (error) {
    logger.error('Error removing contacts from campaign:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// Get campaign statistics
router.get('/:id/stats', async (req, res) => {
  try {
    const stats = await campaignManagementService.getCampaignStatistics(req.params.id);
    
    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    logger.error('Error getting campaign statistics:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// Dialer control endpoints
router.post('/dialer/start', async (req, res) => {
  try {
    const started = await outboundCallEngine.startDialer();
    
    if (started) {
      res.json({
        success: true,
        message: 'Outbound dialer started successfully'
      });
    } else {
      res.status(400).json({
        success: false,
        error: 'Dialer is already running'
      });
    }

  } catch (error) {
    logger.error('Error starting dialer:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.post('/dialer/stop', async (req, res) => {
  try {
    const stopped = await outboundCallEngine.stopDialer();
    
    if (stopped) {
      res.json({
        success: true,
        message: 'Outbound dialer stopped successfully'
      });
    } else {
      res.status(400).json({
        success: false,
        error: 'Dialer is not running'
      });
    }

  } catch (error) {
    logger.error('Error stopping dialer:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

router.get('/dialer/status', async (req, res) => {
  try {
    const stats = outboundCallEngine.getDialerStats();
    const activeCalls = outboundCallEngine.getActiveCalls();
    
    res.json({
      success: true,
      data: {
        stats,
        activeCalls
      }
    });

  } catch (error) {
    logger.error('Error getting dialer status:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// System statistics
router.get('/system/stats', async (req, res) => {
  try {
    const stats = await campaignManagementService.getSystemStats();
    
    res.json({
      success: true,
      data: stats
    });

  } catch (error) {
    logger.error('Error getting system stats:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;