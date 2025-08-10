const sequelize = require('../config/database');
const Call = require('./Call');
const Conversation = require('./Conversation');
const ConversationTurn = require('./ConversationTurn');
const User = require('./User');
const Campaign = require('./Campaign');
const Contact = require('./Contact');
const CampaignContact = require('./CampaignContact');
const VoiceProfile = require('./VoiceProfile');

// Define associations
Call.hasMany(Conversation, { 
  foreignKey: 'callId', 
  as: 'conversations',
  onDelete: 'CASCADE'
});
Conversation.belongsTo(Call, { 
  foreignKey: 'callId', 
  as: 'call' 
});

Conversation.hasMany(ConversationTurn, { 
  foreignKey: 'conversationId', 
  as: 'turns',
  onDelete: 'CASCADE'
});
ConversationTurn.belongsTo(Conversation, { 
  foreignKey: 'conversationId', 
  as: 'conversation' 
});

User.hasMany(Call, { 
  foreignKey: 'userId', 
  as: 'calls',
  onDelete: 'SET NULL'
});
Call.belongsTo(User, { 
  foreignKey: 'userId', 
  as: 'user' 
});

// Campaign and Contact associations
Campaign.hasMany(CampaignContact, {
  foreignKey: 'campaignId',
  as: 'campaignContacts',
  onDelete: 'CASCADE'
});
CampaignContact.belongsTo(Campaign, {
  foreignKey: 'campaignId',
  as: 'campaign'
});

Contact.hasMany(CampaignContact, {
  foreignKey: 'contactId',
  as: 'campaignContacts',
  onDelete: 'CASCADE'
});
CampaignContact.belongsTo(Contact, {
  foreignKey: 'contactId',
  as: 'contact'
});

// Campaign and Call associations
Campaign.hasMany(Call, {
  foreignKey: 'campaignId',
  as: 'calls',
  onDelete: 'SET NULL'
});
Call.belongsTo(Campaign, {
  foreignKey: 'campaignId',
  as: 'campaign'
});

// Contact and Call associations
Contact.hasMany(Call, {
  foreignKey: 'contactId',
  as: 'calls',
  onDelete: 'SET NULL'
});
Call.belongsTo(Contact, {
  foreignKey: 'contactId',
  as: 'contact'
});

module.exports = {
  sequelize,
  Call,
  Conversation,
  ConversationTurn,
  User,
  Campaign,
  Contact,
  CampaignContact,
  VoiceProfile
};