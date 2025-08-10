const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const CampaignContact = sequelize.define('CampaignContact', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  campaignId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'campaigns',
      key: 'id'
    }
  },
  contactId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'contacts',
      key: 'id'
    }
  },
  
  // Campaign-specific contact status
  status: {
    type: DataTypes.ENUM('pending', 'calling', 'completed', 'failed', 'skipped', 'dnc'),
    allowNull: false,
    defaultValue: 'pending'
  },
  priority: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 100, // Lower number = higher priority
    validate: {
      min: 1,
      max: 1000
    }
  },
  
  // Call attempt tracking
  attemptCount: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  maxAttempts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 3
  },
  nextAttemptAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  lastAttemptAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  
  // Call outcomes
  callOutcomes: {
    type: DataTypes.JSON,
    allowNull: false,
    defaultValue: []
    // Array of: { timestamp, outcome, duration, callSid, notes }
  },
  bestOutcome: {
    type: DataTypes.ENUM('connected', 'voicemail', 'busy', 'no_answer', 'failed', 'dnc_request'),
    allowNull: true
  },
  totalConnectedTime: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0 // in seconds
  },
  
  // Campaign results
  converted: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  conversionDate: {
    type: DataTypes.DATE,
    allowNull: true
  },
  conversionValue: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true
  },
  conversionNotes: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  
  // Scheduling and timing
  preferredCallTime: {
    type: DataTypes.DATE,
    allowNull: true
  },
  timezone: {
    type: DataTypes.STRING,
    allowNull: true
  },
  doNotCallBefore: {
    type: DataTypes.TIME,
    allowNull: true
  },
  doNotCallAfter: {
    type: DataTypes.TIME,
    allowNull: true
  },
  
  // Custom campaign data
  customData: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {}
  },
  assignedAgent: {
    type: DataTypes.STRING,
    allowNull: true
  },
  
  // Metadata
  addedBy: {
    type: DataTypes.STRING,
    allowNull: false
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true
  }
}, {
  tableName: 'campaign_contacts',
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['campaignId', 'contactId']
    },
    {
      fields: ['status']
    },
    {
      fields: ['priority']
    },
    {
      fields: ['nextAttemptAt']
    },
    {
      fields: ['campaignId', 'status']
    },
    {
      fields: ['converted']
    },
    {
      fields: ['assignedAgent']
    }
  ]
});

// Instance methods
CampaignContact.prototype.addCallOutcome = function(outcome, duration = 0, callSid = null, notes = null) {
  const callResult = {
    timestamp: new Date().toISOString(),
    outcome,
    duration,
    callSid,
    notes
  };
  
  this.callOutcomes = [...(this.callOutcomes || []), callResult];
  this.attemptCount += 1;
  this.lastAttemptAt = new Date();
  
  if (outcome === 'connected') {
    this.totalConnectedTime += duration;
    this.bestOutcome = 'connected';
  } else if (!this.bestOutcome || this.isOutcomeBetter(outcome, this.bestOutcome)) {
    this.bestOutcome = outcome;
  }
  
  // Update status based on outcome
  if (outcome === 'dnc_request') {
    this.status = 'dnc';
  } else if (outcome === 'connected') {
    this.status = 'completed';
  } else if (this.attemptCount >= this.maxAttempts) {
    this.status = 'failed';
  }
};

CampaignContact.prototype.isOutcomeBetter = function(newOutcome, currentBest) {
  const outcomeRanking = {
    'connected': 5,
    'voicemail': 4,
    'busy': 3,
    'no_answer': 2,
    'failed': 1,
    'dnc_request': 0
  };
  
  return (outcomeRanking[newOutcome] || 0) > (outcomeRanking[currentBest] || 0);
};

CampaignContact.prototype.canAttemptCall = function() {
  if (this.status === 'completed' || this.status === 'dnc') return false;
  if (this.attemptCount >= this.maxAttempts) return false;
  if (this.nextAttemptAt && new Date() < new Date(this.nextAttemptAt)) return false;
  
  return true;
};

CampaignContact.prototype.scheduleNextAttempt = function(retryIntervalHours = 24) {
  if (this.attemptCount < this.maxAttempts && this.status !== 'dnc') {
    const nextAttempt = new Date();
    nextAttempt.setHours(nextAttempt.getHours() + retryIntervalHours);
    this.nextAttemptAt = nextAttempt;
  }
};

CampaignContact.prototype.markConverted = function(value = null, notes = null) {
  this.converted = true;
  this.conversionDate = new Date();
  this.conversionValue = value;
  this.conversionNotes = notes;
  this.status = 'completed';
};

CampaignContact.prototype.getCallHistory = function() {
  return (this.callOutcomes || []).map(outcome => ({
    ...outcome,
    timestamp: new Date(outcome.timestamp)
  })).sort((a, b) => b.timestamp - a.timestamp);
};

CampaignContact.prototype.getLastCallOutcome = function() {
  const history = this.getCallHistory();
  return history.length > 0 ? history[0] : null;
};

CampaignContact.prototype.getSuccessRate = function() {
  const outcomes = this.callOutcomes || [];
  if (outcomes.length === 0) return 0;
  
  const successfulCalls = outcomes.filter(o => o.outcome === 'connected').length;
  return (successfulCalls / outcomes.length) * 100;
};

CampaignContact.prototype.isHighPriority = function() {
  return this.priority <= 50; // Lower numbers = higher priority
};

module.exports = CampaignContact;