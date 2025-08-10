const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const User = sequelize.define('User', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  phoneNumber: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    validate: {
      isPhone(value) {
        if (!/^\+[1-9]\d{1,14}$/.test(value)) {
          throw new Error('Phone number must be in E.164 format');
        }
      }
    }
  },
  name: {
    type: DataTypes.STRING,
    allowNull: true
  },
  preferences: {
    type: DataTypes.JSONB,
    defaultValue: {},
    allowNull: false
  },
  isBlocked: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    allowNull: false
  },
  lastCallAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  totalCalls: {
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
  tableName: 'users',
  timestamps: true,
  indexes: [
    {
      fields: ['phoneNumber']
    },
    {
      fields: ['lastCallAt']
    },
    {
      fields: ['isBlocked']
    }
  ]
});

module.exports = User;