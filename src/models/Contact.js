const { DataTypes } = require('sequelize');
const sequelize  = require('../config/database');

const Contact = sequelize.define('Contact', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  
  // Basic contact information
  phoneNumber: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notEmpty: true,
      is: /^\+?[1-9]\d{1,14}$/ // E.164 format validation
    }
  },
  firstName: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [0, 100]
    }
  },
  lastName: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [0, 100]
    }
  },
  email: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      isEmail: true
    }
  },
  
  // Contact preferences
  preferredName: {
    type: DataTypes.STRING,
    allowNull: true
  },
  timezone: {
    type: DataTypes.STRING,
    allowNull: true,
    defaultValue: 'UTC'
  },
  language: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'en-US'
  },
  
  // Contact status and compliance
  status: {
    type: DataTypes.ENUM('active', 'dnc', 'invalid', 'blocked'),
    allowNull: false,
    defaultValue: 'active'
  },
  dncStatus: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  consentGiven: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  consentDate: {
    type: DataTypes.DATE,
    allowNull: true
  },
  
  // Contact categorization
  segment: {
    type: DataTypes.STRING,
    allowNull: true // e.g., 'high-value', 'new-customer', 'at-risk'
  },
  priority: {
    type: DataTypes.ENUM('low', 'medium', 'high', 'urgent'),
    allowNull: false,
    defaultValue: 'medium'
  },
  customerType: {
    type: DataTypes.ENUM('prospect', 'customer', 'former_customer', 'partner'),
    allowNull: false,
    defaultValue: 'prospect'
  },
  
  // Contact history and behavior
  totalCalls: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  successfulCalls: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  lastCallDate: {
    type: DataTypes.DATE,
    allowNull: true
  },
  lastCallOutcome: {
    type: DataTypes.ENUM('connected', 'voicemail', 'busy', 'no_answer', 'failed', 'dnc_request'),
    allowNull: true
  },
  
  // Best contact times (learned from interaction history)
  bestCallTimes: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {
      monday: ['09:00-12:00', '14:00-17:00'],
      tuesday: ['09:00-12:00', '14:00-17:00'],
      wednesday: ['09:00-12:00', '14:00-17:00'],
      thursday: ['09:00-12:00', '14:00-17:00'],
      friday: ['09:00-12:00', '14:00-17:00'],
      saturday: [],
      sunday: []
    }
  },
  
  // Additional contact data
  customFields: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {}
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  tags: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: []
  },
  
  // Integration data
  crmId: {
    type: DataTypes.STRING,
    allowNull: true // External CRM system ID
  },
  externalIds: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {} // Map of external system IDs
  },
  
  // Metadata
  source: {
    type: DataTypes.STRING,
    allowNull: true // How this contact was acquired
  },
  createdBy: {
    type: DataTypes.STRING,
    allowNull: false
  },
  lastUpdatedBy: {
    type: DataTypes.STRING,
    allowNull: true
  }
}, {
  tableName: 'contacts',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['phoneNumber']
    },
    {
      fields: ['status']
    },
    {
      fields: ['customerType']
    },
    {
      fields: ['priority']
    },
    {
      fields: ['segment']
    },
    {
      fields: ['lastCallDate']
    },
    {
      fields: ['crmId']
    },
    {
      fields: ['email']
    }
  ]
});

// Instance methods
Contact.prototype.getFullName = function() {
  const parts = [this.firstName, this.lastName].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : null;
};

Contact.prototype.getDisplayName = function() {
  return this.preferredName || this.getFullName() || this.phoneNumber;
};

Contact.prototype.canBeCalled = function() {
  return this.status === 'active' && !this.dncStatus;
};

Contact.prototype.getSuccessRate = function() {
  return this.totalCalls > 0 ? (this.successfulCalls / this.totalCalls) * 100 : 0;
};

Contact.prototype.shouldRetry = function(maxAttempts = 3, retryIntervalHours = 24) {
  if (!this.lastCallDate) return true;
  if (this.totalCalls >= maxAttempts) return false;
  if (this.lastCallOutcome === 'dnc_request') return false;
  
  const hoursSinceLastCall = (Date.now() - new Date(this.lastCallDate).getTime()) / (1000 * 60 * 60);
  return hoursSinceLastCall >= retryIntervalHours;
};

Contact.prototype.getBestCallTime = function(targetDate = new Date()) {
  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dayName = dayNames[targetDate.getDay()];
  
  const dayTimes = this.bestCallTimes[dayName] || [];
  if (dayTimes.length === 0) return null;
  
  // Return the first available time slot for the day
  return dayTimes[0];
};

Contact.prototype.updateCallHistory = function(outcome, connected = false) {
  this.totalCalls += 1;
  if (connected) {
    this.successfulCalls += 1;
  }
  this.lastCallDate = new Date();
  this.lastCallOutcome = outcome;
};

Contact.prototype.addDNCRequest = function() {
  this.dncStatus = true;
  this.status = 'dnc';
  this.lastCallOutcome = 'dnc_request';
};

module.exports = Contact;