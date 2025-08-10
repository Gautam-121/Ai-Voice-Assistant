const { DataTypes } = require('sequelize');
const sequelize  = require('../config/database');

const Campaign = sequelize.define('Campaign', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notEmpty: true,
      len: [1, 255]
    }
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  type: {
    type: DataTypes.ENUM('marketing', 'survey', 'reminder', 'follow_up', 'support'),
    allowNull: false,
    defaultValue: 'marketing'
  },
  status: {
    type: DataTypes.ENUM('draft', 'scheduled', 'active', 'paused', 'completed', 'cancelled'),
    allowNull: false,
    defaultValue: 'draft'
  },
  dialerType: {
    type: DataTypes.ENUM('preview', 'progressive', 'predictive'),
    allowNull: false,
    defaultValue: 'progressive'
  },
  
  // Scheduling
  startDate: {
    type: DataTypes.DATE,
    allowNull: true
  },
  endDate: {
    type: DataTypes.DATE,
    allowNull: true
  },
  timezone: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'UTC'
  },
  
  // Calling hours
  callingHours: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: {
      monday: { start: '09:00', end: '17:00', enabled: true },
      tuesday: { start: '09:00', end: '17:00', enabled: true },
      wednesday: { start: '09:00', end: '17:00', enabled: true },
      thursday: { start: '09:00', end: '17:00', enabled: true },
      friday: { start: '09:00', end: '17:00', enabled: true },
      saturday: { start: '10:00', end: '14:00', enabled: false },
      sunday: { start: '10:00', end: '14:00', enabled: false }
    }
  },
  
  // Campaign settings
  maxAttemptsPerContact: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 3,
    validate: {
      min: 1,
      max: 10
    }
  },
  retryIntervalHours: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 24,
    validate: {
      min: 1,
      max: 168 // 1 week
    }
  },
  callsPerMinute: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 10,
    validate: {
      min: 1,
      max: 100
    }
  },
  
  // Voice and script settings
  voiceProfileId: {
    type: DataTypes.UUID,
    allowNull: true
  },
  greetingScript: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  
  // Compliance settings
  respectDNC: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  requireConsent: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  complianceNotes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  
  // Statistics
  totalContacts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  contactsDialed: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  contactsReached: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  conversionCount: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  
  // Metadata
  createdBy: {
    type: DataTypes.STRING,
    allowNull: false
  },
  tags: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: []
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {}
  }
}, {
  tableName: 'campaigns',
  timestamps: true,
  indexes: [
    {
      fields: ['status']
    },
    {
      fields: ['type']
    },
    {
      fields: ['startDate']
    },
    {
      fields: ['createdBy']
    }
  ]
});

// Instance methods
Campaign.prototype.getConversionRate = function() {
  return this.contactsReached > 0 ? (this.conversionCount / this.contactsReached) * 100 : 0;
};

Campaign.prototype.getContactRate = function() {
  return this.contactsDialed > 0 ? (this.contactsReached / this.contactsDialed) * 100 : 0;
};

Campaign.prototype.isActive = function() {
  const now = new Date();
  const start = this.startDate ? new Date(this.startDate) : null;
  const end = this.endDate ? new Date(this.endDate) : null;
  
  return this.status === 'active' && 
         (!start || now >= start) && 
         (!end || now <= end);
};

Campaign.prototype.canCallNow = function(timezone = null) {
  const tz = timezone || this.timezone;
  const now = new Date();
  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const today = dayNames[now.getDay()];
  
  const todaySchedule = this.callingHours[today];
  if (!todaySchedule || !todaySchedule.enabled) {
    return false;
  }
  
  // Convert current time to campaign timezone
  const currentTime = now.toLocaleTimeString('en-US', { 
    timeZone: tz, 
    hour12: false, 
    hour: '2-digit', 
    minute: '2-digit' 
  });
  
  return currentTime >= todaySchedule.start && currentTime <= todaySchedule.end;
};

module.exports = Campaign;