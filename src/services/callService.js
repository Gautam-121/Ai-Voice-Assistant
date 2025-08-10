const { Call, User, Conversation } = require('../models');
const logger = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class CallService {
  async createCall(callData) {
    try {
      // Find or create user based on phone number
      let user = null;
      if (callData.fromNumber && callData.direction === 'inbound') {
        user = await this.findOrCreateUser(callData.fromNumber);
      } else if (callData.toNumber && callData.direction === 'outbound') {
        user = await this.findOrCreateUser(callData.toNumber);
      }

      const call = await Call.create({
        ...callData,
        userId: user ? user.id : null,
        startTime: new Date()
      });

      logger.info(`Call created: ${call.id} for Twilio SID: ${call.twilioCallSid}`);
      return call;

    } catch (error) {
      logger.error('Error creating call:', error);
      throw error;
    }
  }

  async findOrCreateUser(phoneNumber) {
    try {
      let user = await User.findOne({ where: { phoneNumber } });
      
      if (!user) {
        user = await User.create({
          phoneNumber,
          totalCalls: 1,
          lastCallAt: new Date()
        });
        logger.info(`New user created: ${user.id} for phone: ${phoneNumber}`);
      } else {
        // Update user stats
        await user.update({
          totalCalls: user.totalCalls + 1,
          lastCallAt: new Date()
        });
        logger.info(`User updated: ${user.id} for phone: ${phoneNumber}`);
      }

      return user;

    } catch (error) {
      logger.error('Error finding/creating user:', error);
      throw error;
    }
  }

  async updateCallStatus(twilioCallSid, status) {
    try {
      const call = await Call.findOne({ where: { twilioCallSid } });
      
      if (!call) {
        logger.warn(`Call not found for Twilio SID: ${twilioCallSid}`);
        return null;
      }

      await call.update({ status });
      logger.info(`Call status updated: ${call.id} -> ${status}`);
      
      return call;

    } catch (error) {
      logger.error('Error updating call status:', error);
      throw error;
    }
  }

  async updateCallWithFinalDetails(callData) {
    try {
      const { CallSid, CallStatus, CallDuration, RecordingUrl } = callData;
      
      const call = await Call.findOne({ where: { twilioCallSid: CallSid } });
      
      if (!call) {
        logger.warn(`Call not found for final update: ${CallSid}`);
        return null;
      }

      const updates = {
        status: CallStatus,
        endTime: new Date()
      };

      if (CallDuration) {
        updates.duration = parseInt(CallDuration);
      }

      if (RecordingUrl) {
        updates.recordingUrl = RecordingUrl;
      }

      await call.update(updates);
      logger.info(`Call finalized: ${call.id} with status: ${CallStatus}`);
      
      return call;

    } catch (error) {
      logger.error('Error updating call with final details:', error);
      throw error;
    }
  }

  async createConversation(callId, sessionId) {
    try {
      const conversation = await Conversation.create({
        callId,
        sessionId,
        status: 'active',
        startTime: new Date()
      });

      logger.info(`Conversation created: ${conversation.id} for call: ${callId}`);
      return conversation;

    } catch (error) {
      logger.error('Error creating conversation:', error);
      throw error;
    }
  }

  async endConversation(sessionId, outcome = 'completed') {
    try {
      const conversation = await Conversation.findOne({ where: { sessionId } });
      
      if (!conversation) {
        logger.warn(`Conversation not found for session: ${sessionId}`);
        return null;
      }

      await conversation.update({
        status: 'completed',
        outcome,
        endTime: new Date()
      });

      logger.info(`Conversation ended: ${conversation.id} with outcome: ${outcome}`);
      return conversation;

    } catch (error) {
      logger.error('Error ending conversation:', error);
      throw error;
    }
  }

  async getCallStats(timeframe = '24h') {
    try {
      const timeAgo = new Date();
      
      switch (timeframe) {
        case '1h':
          timeAgo.setHours(timeAgo.getHours() - 1);
          break;
        case '24h':
          timeAgo.setHours(timeAgo.getHours() - 24);
          break;
        case '7d':
          timeAgo.setDate(timeAgo.getDate() - 7);
          break;
        case '30d':
          timeAgo.setDate(timeAgo.getDate() - 30);
          break;
        default:
          timeAgo.setHours(timeAgo.getHours() - 24);
      }

      const stats = await Call.findAll({
        where: {
          createdAt: {
            [require('sequelize').Op.gte]: timeAgo
          }
        },
        attributes: [
          'status',
          'direction',
          [require('sequelize').fn('COUNT', '*'), 'count'],
          [require('sequelize').fn('AVG', require('sequelize').col('duration')), 'avgDuration']
        ],
        group: ['status', 'direction']
      });

      return stats;

    } catch (error) {
      logger.error('Error getting call stats:', error);
      throw error;
    }
  }

  async getCallById(callId) {
    try {
      const call = await Call.findByPk(callId, {
        include: [
          { model: User, as: 'user' },
          { model: Conversation, as: 'conversations' }
        ]
      });

      return call;

    } catch (error) {
      logger.error('Error getting call by ID:', error);
      throw error;
    }
  }

  async searchCalls(filters = {}) {
    try {
      const whereClause = {};
      
      if (filters.phoneNumber) {
        whereClause[require('sequelize').Op.or] = [
          { fromNumber: filters.phoneNumber },
          { toNumber: filters.phoneNumber }
        ];
      }

      if (filters.status) {
        whereClause.status = filters.status;
      }

      if (filters.direction) {
        whereClause.direction = filters.direction;
      }

      if (filters.startDate && filters.endDate) {
        whereClause.createdAt = {
          [require('sequelize').Op.between]: [filters.startDate, filters.endDate]
        };
      }

      const calls = await Call.findAll({
        where: whereClause,
        include: [
          { model: User, as: 'user' }
        ],
        order: [['createdAt', 'DESC']],
        limit: filters.limit || 100,
        offset: filters.offset || 0
      });

      return calls;

    } catch (error) {
      logger.error('Error searching calls:', error);
      throw error;
    }
  }
}

module.exports = new CallService();