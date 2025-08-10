const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const ConversationTurn = sequelize.define('ConversationTurn', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  conversationId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'conversations',
      key: 'id'
    }
  },
  turnNumber: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  speaker: {
    type: DataTypes.ENUM('user', 'assistant'),
    allowNull: false
  },
  audioUrl: {
    type: DataTypes.STRING,
    allowNull: true
  },
  transcriptionText: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  transcriptionConfidence: {
    type: DataTypes.FLOAT,
    allowNull: true,
    validate: {
      min: 0,
      max: 1
    }
  },
  responseText: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  responseAudioUrl: {
    type: DataTypes.STRING,
    allowNull: true
  },
  processingTimeMs: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  intent: {
    type: DataTypes.STRING,
    allowNull: true
  },
  entities: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  },
  sentiment: {
    type: DataTypes.ENUM('positive', 'neutral', 'negative'),
    allowNull: true
  },
  sentimentScore: {
    type: DataTypes.FLOAT,
    allowNull: true,
    validate: {
      min: -1,
      max: 1
    }
  },
  aiModelUsed: {
    type: DataTypes.STRING,
    allowNull: true
  },
  tokenCount: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  cost: {
    type: DataTypes.DECIMAL(10, 6),
    allowNull: true
  },
  metadata: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  }
}, {
  tableName: 'conversation_turns',
  timestamps: true,
  indexes: [
    {
      fields: ['conversationId']
    },
    {
      fields: ['turnNumber']
    },
    {
      fields: ['speaker']
    },
    {
      fields: ['intent']
    },
    {
      fields: ['sentiment']
    },
    {
      unique: true,
      fields: ['conversationId', 'turnNumber']
    }
  ]
});

module.exports = ConversationTurn;