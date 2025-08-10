const logger = require('../utils/logger');
const Campaign = require('../models/Campaign');
const Contact = require('../models/Contact');
const CampaignContact = require('../models/CampaignContact');
const outboundCallEngine = require('./outboundCallEngine');
const { Op } = require('sequelize');

class CampaignManagementService {
  constructor() {
    this.campaignStats = {
      totalCampaigns: 0,
      activeCampaigns: 0,
      completedCampaigns: 0,
      totalContacts: 0,
      totalCalls: 0
    };
  }

  async createCampaign(campaignData, createdBy) {
    try {
      logger.info('Creating new campaign', { name: campaignData.name, createdBy });

      const campaign = await Campaign.create({
        ...campaignData,
        createdBy,
        status: 'draft'
      });

      this.campaignStats.totalCampaigns++;

      logger.info('Campaign created successfully', {
        campaignId: campaign.id,
        name: campaign.name
      });

      return campaign;

    } catch (error) {
      logger.error('Error creating campaign:', error);
      throw error;
    }
  }

  async updateCampaign(campaignId, updateData, updatedBy) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      // Prevent updating active campaigns with certain changes
      if (campaign.status === 'active') {
        const restrictedFields = ['dialerType', 'callingHours', 'maxAttemptsPerContact'];
        const hasRestrictedChanges = restrictedFields.some(field => field in updateData);
        
        if (hasRestrictedChanges) {
          throw new Error('Cannot modify dialer settings while campaign is active');
        }
      }

      await campaign.update({
        ...updateData,
        updatedBy
      });

      logger.info('Campaign updated', { campaignId, updatedBy });
      return campaign;

    } catch (error) {
      logger.error('Error updating campaign:', error);
      throw error;
    }
  }

  async deleteCampaign(campaignId) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      if (campaign.status === 'active') {
        throw new Error('Cannot delete active campaign. Please stop it first.');
      }

      // Delete campaign contacts
      await CampaignContact.destroy({
        where: { campaignId }
      });

      // Delete campaign
      await campaign.destroy();

      this.campaignStats.totalCampaigns--;

      logger.info('Campaign deleted', { campaignId });
      return true;

    } catch (error) {
      logger.error('Error deleting campaign:', error);
      throw error;
    }
  }

  async startCampaign(campaignId) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      if (campaign.status !== 'draft' && campaign.status !== 'paused') {
        throw new Error(`Cannot start campaign with status: ${campaign.status}`);
      }

      // Validate campaign has contacts
      const contactCount = await CampaignContact.count({
        where: { campaignId }
      });

      if (contactCount === 0) {
        throw new Error('Campaign has no contacts. Please add contacts before starting.');
      }

      // Update campaign status
      await campaign.update({
        status: 'active',
        startDate: campaign.startDate || new Date()
      });

      this.campaignStats.activeCampaigns++;

      logger.info('Campaign started', { campaignId, name: campaign.name });

      // Start the outbound dialer if not already running
      if (!outboundCallEngine.isRunning) {
        await outboundCallEngine.startDialer();
      }

      return campaign;

    } catch (error) {
      logger.error('Error starting campaign:', error);
      throw error;
    }
  }

  async pauseCampaign(campaignId) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      if (campaign.status !== 'active') {
        throw new Error(`Cannot pause campaign with status: ${campaign.status}`);
      }

      await campaign.update({ status: 'paused' });

      this.campaignStats.activeCampaigns--;

      logger.info('Campaign paused', { campaignId });
      return campaign;

    } catch (error) {
      logger.error('Error pausing campaign:', error);
      throw error;
    }
  }

  async stopCampaign(campaignId) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      if (!['active', 'paused'].includes(campaign.status)) {
        throw new Error(`Cannot stop campaign with status: ${campaign.status}`);
      }

      await campaign.update({
        status: 'completed',
        endDate: new Date()
      });

      if (campaign.status === 'active') {
        this.campaignStats.activeCampaigns--;
      }
      this.campaignStats.completedCampaigns++;

      logger.info('Campaign stopped', { campaignId });
      return campaign;

    } catch (error) {
      logger.error('Error stopping campaign:', error);
      throw error;
    }
  }

  async addContactsToCampaign(campaignId, contacts, addedBy) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      const campaignContacts = [];
      let addedCount = 0;
      let skippedCount = 0;

      for (const contactData of contacts) {
        try {
          // Find or create contact
          let contact = await Contact.findOne({
            where: { phoneNumber: contactData.phoneNumber }
          });

          if (!contact) {
            contact = await Contact.create({
              ...contactData,
              createdBy: addedBy
            });
          }

          // Check if contact is already in campaign
          const existingCampaignContact = await CampaignContact.findOne({
            where: {
              campaignId,
              contactId: contact.id
            }
          });

          if (existingCampaignContact) {
            skippedCount++;
            continue;
          }

          // Add to campaign
          const campaignContact = await CampaignContact.create({
            campaignId,
            contactId: contact.id,
            priority: contactData.priority || 100,
            maxAttempts: contactData.maxAttempts || campaign.maxAttemptsPerContact,
            customData: contactData.customData || {},
            addedBy
          });

          campaignContacts.push(campaignContact);
          addedCount++;

        } catch (contactError) {
          logger.error('Error adding contact to campaign:', contactError, {
            phoneNumber: contactData.phoneNumber
          });
          skippedCount++;
        }
      }

      // Update campaign contact count
      await campaign.update({
        totalContacts: campaign.totalContacts + addedCount
      });

      this.campaignStats.totalContacts += addedCount;

      logger.info('Contacts added to campaign', {
        campaignId,
        addedCount,
        skippedCount,
        totalRequested: contacts.length
      });

      return {
        addedCount,
        skippedCount,
        totalContacts: campaign.totalContacts + addedCount,
        campaignContacts
      };

    } catch (error) {
      logger.error('Error adding contacts to campaign:', error);
      throw error;
    }
  }

  async removeContactsFromCampaign(campaignId, contactIds) {
    try {
      const campaign = await Campaign.findByPk(campaignId);
      
      if (!campaign) {
        throw new Error('Campaign not found');
      }

      if (campaign.status === 'active') {
        throw new Error('Cannot remove contacts from active campaign');
      }

      const deletedCount = await CampaignContact.destroy({
        where: {
          campaignId,
          contactId: { [Op.in]: contactIds }
        }
      });

      // Update campaign contact count
      await campaign.update({
        totalContacts: Math.max(0, campaign.totalContacts - deletedCount)
      });

      this.campaignStats.totalContacts -= deletedCount;

      logger.info('Contacts removed from campaign', {
        campaignId,
        removedCount: deletedCount
      });

      return deletedCount;

    } catch (error) {
      logger.error('Error removing contacts from campaign:', error);
      throw error;
    }
  }

  async getCampaignDetails(campaignId, includeContacts = false) {
    try {
      const includeOptions = [];
      
      if (includeContacts) {
        includeOptions.push({
          model: CampaignContact,
          as: 'campaignContacts',
          include: [{
            model: Contact,
            as: 'contact'
          }]
        });
      }

      const campaign = await Campaign.findByPk(campaignId, {
        include: includeOptions
      });

      if (!campaign) {
        throw new Error('Campaign not found');
      }

      // Get campaign statistics
      const stats = await this.getCampaignStatistics(campaignId);

      return {
        ...campaign.toJSON(),
        statistics: stats
      };

    } catch (error) {
      logger.error('Error getting campaign details:', error);
      throw error;
    }
  }

  async getCampaignStatistics(campaignId) {
    try {
      const campaignContacts = await CampaignContact.findAll({
        where: { campaignId }
      });

      const stats = {
        totalContacts: campaignContacts.length,
        contactsDialed: campaignContacts.filter(cc => cc.attemptCount > 0).length,
        contactsReached: campaignContacts.filter(cc => cc.bestOutcome === 'connected').length,
        conversions: campaignContacts.filter(cc => cc.converted).length,
        
        // Status breakdown
        statusBreakdown: {
          pending: campaignContacts.filter(cc => cc.status === 'pending').length,
          calling: campaignContacts.filter(cc => cc.status === 'calling').length,
          completed: campaignContacts.filter(cc => cc.status === 'completed').length,
          failed: campaignContacts.filter(cc => cc.status === 'failed').length,
          dnc: campaignContacts.filter(cc => cc.status === 'dnc').length
        },

        // Outcome breakdown
        outcomeBreakdown: {
          connected: campaignContacts.filter(cc => cc.bestOutcome === 'connected').length,
          voicemail: campaignContacts.filter(cc => cc.bestOutcome === 'voicemail').length,
          busy: campaignContacts.filter(cc => cc.bestOutcome === 'busy').length,
          no_answer: campaignContacts.filter(cc => cc.bestOutcome === 'no_answer').length,
          failed: campaignContacts.filter(cc => cc.bestOutcome === 'failed').length
        },

        // Performance metrics
        conversionRate: 0,
        contactRate: 0,
        averageAttempts: 0,
        totalCallTime: 0
      };

      // Calculate rates
      if (stats.contactsReached > 0) {
        stats.conversionRate = (stats.conversions / stats.contactsReached) * 100;
      }
      
      if (stats.contactsDialed > 0) {
        stats.contactRate = (stats.contactsReached / stats.contactsDialed) * 100;
      }

      // Calculate averages
      if (campaignContacts.length > 0) {
        stats.averageAttempts = campaignContacts.reduce((sum, cc) => sum + cc.attemptCount, 0) / campaignContacts.length;
        stats.totalCallTime = campaignContacts.reduce((sum, cc) => sum + cc.totalConnectedTime, 0);
      }

      return stats;

    } catch (error) {
      logger.error('Error getting campaign statistics:', error);
      throw error;
    }
  }

  async getCampaignList(filters = {}, pagination = {}) {
    try {
      const { page = 1, limit = 20 } = pagination;
      const offset = (page - 1) * limit;

      const whereClause = {};
      
      if (filters.status) {
        whereClause.status = filters.status;
      }
      
      if (filters.type) {
        whereClause.type = filters.type;
      }
      
      if (filters.createdBy) {
        whereClause.createdBy = filters.createdBy;
      }

      if (filters.dateRange) {
        whereClause.createdAt = {
          [Op.between]: [filters.dateRange.start, filters.dateRange.end]
        };
      }

      const campaigns = await Campaign.findAndCountAll({
        where: whereClause,
        order: [['createdAt', 'DESC']],
        limit,
        offset
      });

      // Add basic statistics for each campaign
      const campaignsWithStats = await Promise.all(
        campaigns.rows.map(async (campaign) => {
          const stats = await this.getCampaignStatistics(campaign.id);
          return {
            ...campaign.toJSON(),
            statistics: stats
          };
        })
      );

      return {
        campaigns: campaignsWithStats,
        pagination: {
          page,
          limit,
          total: campaigns.count,
          pages: Math.ceil(campaigns.count / limit)
        }
      };

    } catch (error) {
      logger.error('Error getting campaign list:', error);
      throw error;
    }
  }

  async duplicateCampaign(campaignId, newName, createdBy) {
    try {
      const originalCampaign = await Campaign.findByPk(campaignId);
      
      if (!originalCampaign) {
        throw new Error('Campaign not found');
      }

      // Create duplicate campaign
      const duplicateData = originalCampaign.toJSON();
      delete duplicateData.id;
      delete duplicateData.createdAt;
      delete duplicateData.updatedAt;
      
      const duplicateCampaign = await Campaign.create({
        ...duplicateData,
        name: newName || `${originalCampaign.name} (Copy)`,
        status: 'draft',
        createdBy,
        totalContacts: 0,
        contactsDialed: 0,
        contactsReached: 0,
        conversionCount: 0
      });

      // Optionally copy contacts
      const originalContacts = await CampaignContact.findAll({
        where: { campaignId }
      });

      if (originalContacts.length > 0) {
        const contactsToAdd = originalContacts.map(cc => ({
          campaignId: duplicateCampaign.id,
          contactId: cc.contactId,
          priority: cc.priority,
          maxAttempts: cc.maxAttempts,
          customData: cc.customData,
          addedBy: createdBy
        }));

        await CampaignContact.bulkCreate(contactsToAdd);
        
        await duplicateCampaign.update({
          totalContacts: originalContacts.length
        });
      }

      logger.info('Campaign duplicated', {
        originalId: campaignId,
        duplicateId: duplicateCampaign.id,
        name: duplicateCampaign.name
      });

      return duplicateCampaign;

    } catch (error) {
      logger.error('Error duplicating campaign:', error);
      throw error;
    }
  }

  async getSystemStats() {
    try {
      // Get real-time statistics
      const totalCampaigns = await Campaign.count();
      const activeCampaigns = await Campaign.count({ where: { status: 'active' } });
      const completedCampaigns = await Campaign.count({ where: { status: 'completed' } });
      const totalContacts = await CampaignContact.count();
      const totalCalls = await CampaignContact.sum('attemptCount');

      return {
        totalCampaigns,
        activeCampaigns,
        completedCampaigns,
        totalContacts,
        totalCalls: totalCalls || 0,
        dialerStats: outboundCallEngine.getDialerStats(),
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      logger.error('Error getting system stats:', error);
      return this.campaignStats;
    }
  }
}

module.exports = new CampaignManagementService();