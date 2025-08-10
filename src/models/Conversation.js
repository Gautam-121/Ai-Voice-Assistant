const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Conversation = sequelize.define('Conversation', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  callId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'calls',
      key: 'id'
    }
  },
  sessionId: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  status: {
    type: DataTypes.ENUM('active', 'completed', 'transferred', 'failed'),
    allowNull: false,
    defaultValue: 'active'
  },
  startTime: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  },
  endTime: {
    type: DataTypes.DATE,
    allowNull: true
  },
  totalTurns: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  intent: {
    type: DataTypes.STRING,
    allowNull: true
  },
  outcome: {
    type: DataTypes.ENUM(
      'completed', 'transferred_to_human', 'user_hangup', 
      'system_error', 'timeout', 'user_request'
    ),
    allowNull: true
  },
  satisfactionScore: {
    type: DataTypes.INTEGER, // 1-5 scale
    allowNull: true,
    validate: {
      min: 1,
      max: 5
    }
  },
  contextData: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  },
  metadata: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  }
}, {
  tableName: 'conversations',
  timestamps: true,
  indexes: [
    {
      fields: ['callId']
    },
    {
      fields: ['sessionId']
    },
    {
      fields: ['status']
    },
    {
      fields: ['intent']
    },
    {
      fields: ['outcome']
    },
    {
      fields: ['startTime']
    }
  ]
});

module.exports = Conversation;