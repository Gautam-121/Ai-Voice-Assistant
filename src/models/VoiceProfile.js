const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const VoiceProfile = sequelize.define('VoiceProfile', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  provider: {
    type: DataTypes.ENUM('twilio', 'elevenlabs', 'google', 'custom'),
    allowNull: false,
    defaultValue: 'twilio'
  },
  voiceId: {
    type: DataTypes.STRING,
    allowNull: true
  },
  voiceSettings: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  },
  ssmlSettings: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  },
  isDefault: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    allowNull: false
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    allowNull: false
  },
  usageCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    allowNull: false
  },
  metadata: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  }
}, {
  tableName: 'voice_profiles',
  indexes: [
    {
      unique: true,
      fields: ['name']
    },
    {
      fields: ['provider']
    },
    {
      fields: ['isDefault']
    },
    {
      fields: ['isActive']
    }
  ]
});

module.exports = VoiceProfile;