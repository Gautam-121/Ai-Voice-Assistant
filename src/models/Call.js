const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Call = sequelize.define('Call', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  twilioCallSid: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  direction: {
    type: DataTypes.ENUM('inbound', 'outbound'),
    allowNull: false
  },
  fromNumber: {
    type: DataTypes.STRING,
    allowNull: false
  },
  toNumber: {
    type: DataTypes.STRING,
    allowNull: false
  },
  status: {
    type: DataTypes.ENUM(
      'initiated', 'ringing', 'in_progress', 'answered', 'completed', 
      'failed', 'busy', 'no_answer', 'canceled'
    ),
    allowNull: false,
    defaultValue: 'initiated'
  },
  startTime: {
    type: DataTypes.DATE,
    allowNull: true
  },
  endTime: {
    type: DataTypes.DATE,
    allowNull: true
  },
  duration: {
    type: DataTypes.INTEGER, // seconds
    allowNull: true
  },
  recordingUrl: {
    type: DataTypes.STRING,
    allowNull: true
  },
  cost: {
    type: DataTypes.DECIMAL(10, 4),
    allowNull: true
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: true,
    references: {
      model: 'users',
      key: 'id'
    }
  },
  metadata: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  }
}, {
  tableName: 'calls',
  timestamps: true,
  indexes: [
    {
      fields: ['twilioCallSid']
    },
    {
      fields: ['fromNumber']
    },
    {
      fields: ['toNumber']
    },
    {
      fields: ['status']
    },
    {
      fields: ['direction']
    },
    {
      fields: ['startTime']
    },
    {
      fields: ['userId']
    }
  ]
});

module.exports = Call;