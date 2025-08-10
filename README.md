# AI Voice Assistant Platform

A production-ready, enterprise-grade voice assistant platform built with Node.js that can handle both inbound customer calls and outbound campaigns. The system provides natural conversation experiences using advanced AI, maintains context across interactions, and scales to handle hundreds of concurrent calls.

## 🎯 Project Overview

This is a comprehensive voice assistant system that combines artificial intelligence, speech processing, and telephony to create intelligent phone-based interactions. The platform can understand natural language, maintain conversation context, integrate with external systems, and seamlessly transfer calls to human agents when needed.

## 🚀 Key Capabilities

### 1. **Intelligent Inbound Call Handling**
- Natural language conversation using OpenAI GPT-4
- Advanced speech recognition (Deepgram + Twilio STT)
- High-quality voice synthesis (ElevenLabs + SSML)
- Real-time conversation context management
- Emotional intelligence and sentiment analysis
- Multi-language support

### 2. **Outbound Campaign Management**
- Marketing campaigns with personalized messaging
- Customer satisfaction surveys
- Appointment and payment reminders
- Follow-up call automation
- Multi-strategy dialing (Preview, Progressive, Predictive)
- Compliance with DNC (Do Not Call) regulations

### 3. **Smart Call Transfer System**
- Intelligent agent matching based on skills and context
- Complete conversation history preservation
- Warm, cold, and conference transfer options
- Real-time agent management and briefing
- Automatic workload balancing

### 4. **Advanced Features**
- Conversation memory and user preference tracking
- Function calling for external system integration
- Quality scoring and optimization recommendations
- Voice profile customization
- Response caching for performance
- Comprehensive analytics and reporting

## 🔧 Use Cases

### **Customer Support**
- 24/7 automated customer service
- Technical troubleshooting assistance
- Billing and account inquiries
- Complaint handling and resolution
- FAQ automation with escalation options

### **Sales and Marketing**
- Lead qualification calls
- Product demonstrations over the phone
- Promotional campaign calls
- Customer feedback collection
- Upselling and cross-selling automation

### **Healthcare**
- Appointment scheduling and reminders
- Patient intake and screening
- Medication reminders
- Health survey collection
- Telehealth pre-screening

### **Financial Services**
- Account verification calls
- Payment reminders and collections
- Fraud alert notifications
- Customer satisfaction surveys
- Loan application processing

### **Education**
- Student enrollment assistance
- Course information and guidance
- Attendance reminders
- Parent-teacher communication
- Survey and feedback collection

### **Real Estate**
- Property inquiry handling
- Appointment scheduling
- Market research surveys
- Client follow-up calls
- Lead qualification

## 🏗️ System Architecture

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Twilio        │    │   AI Services   │    │   Database      │
│   (Telephony)   │◄──►│   (GPT-4,       │◄──►│   (PostgreSQL,  │
│                 │    │   Deepgram,     │    │   Redis)        │
│                 │    │   ElevenLabs)   │    │                 │
└─────────────────┘    └─────────────────┘    └─────────────────┘
         │                       │                       │
         └───────────────────────┼───────────────────────┘
                                 │
                   ┌─────────────────┐
                   │   Node.js       │
                   │   Express API   │
                   │   (Core Engine) │
                   └─────────────────┘
```

### Core Components

- **Express.js Server**: RESTful API and webhook handling
- **Twilio Integration**: Telephony services and voice processing
- **PostgreSQL**: Persistent data storage with Sequelize ORM
- **Redis**: Session management and caching
- **OpenAI GPT-4**: AI conversation engine
- **Deepgram**: Enhanced speech recognition
- **ElevenLabs**: Advanced text-to-speech
- **Winston**: Structured logging and monitoring

### Database Schema

- **Users**: Caller information and preferences
- **Calls**: Call records and metadata
- **Conversations**: Conversation sessions and context
- **Conversation Turns**: Individual speech interactions
- **Campaigns**: Outbound campaign configurations
- **Contacts**: Contact database with DNC compliance
- **Campaign Contacts**: Campaign-specific contact tracking

## 🛠️ Development Setup

### Prerequisites

- Node.js 18+ LTS
- Docker and Docker Compose
- PostgreSQL 15+ (if running locally)
- Redis 7+ (if running locally)

### Quick Start with Docker

1. **Clone and navigate to the project**:
   ```bash
   cd voice-assistant
   ```

2. **Set up environment variables**:
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Start development environment**:
   ```bash
   npm run docker:dev
   ```

4. **Initialize database**:
   ```bash
   npm run db:setup
   ```

5. **Check health**:
   ```bash
   curl http://localhost:3000/health
   ```

### Local Development (without Docker)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Set up PostgreSQL and Redis locally**

3. **Configure environment**:
   ```bash
   cp .env.example .env
   # Update database and Redis connection details
   ```

4. **Start development server**:
   ```bash
   npm run dev
   ```

## 📡 API Endpoints

### **Health Check**
- `GET /health` - System health status
- `GET /health/detailed` - Detailed component status

### **Campaign Management**

#### **Campaign Operations**
```http
GET /api/campaigns
```
**Description**: Get list of all campaigns
**Query Parameters**:
- `status` (optional): Filter by campaign status (draft, active, paused, completed)
- `type` (optional): Filter by campaign type (marketing, survey, reminder, follow_up)
- `page` (optional): Page number for pagination (default: 1)
- `limit` (optional): Items per page (default: 20)

**Response**:
```json
{
  "success": true,
  "data": {
    "campaigns": [...],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 50,
      "pages": 3
    }
  }
}
```

---

```http
POST /api/campaigns
```
**Description**: Create a new campaign
**Request Body**:
```json
{
  "name": "Summer Sale Campaign",
  "description": "Promotional calls for summer sale",
  "type": "marketing",
  "dialerType": "progressive",
  "callingHours": {
    "monday": { "start": "09:00", "end": "17:00", "enabled": true },
    "tuesday": { "start": "09:00", "end": "17:00", "enabled": true }
  },
  "maxAttemptsPerContact": 3,
  "retryIntervalHours": 24,
  "greetingScript": "Hello {name}! We have an exciting summer sale offer for you.",
  "respectDNC": true
}
```

---

```http
GET /api/campaigns/:id
```
**Description**: Get campaign details
**URL Parameters**:
- `id`: Campaign ID
**Query Parameters**:
- `includeContacts` (optional): Include contacts in response (true/false)

---

```http
PUT /api/campaigns/:id
```
**Description**: Update campaign
**URL Parameters**:
- `id`: Campaign ID
**Request Body**: Same as POST but with fields to update

---

```http
DELETE /api/campaigns/:id
```
**Description**: Delete campaign (only if not active)

#### **Campaign Control**
```http
POST /api/campaigns/:id/start
```
**Description**: Start a campaign

```http
POST /api/campaigns/:id/pause
```
**Description**: Pause an active campaign

```http
POST /api/campaigns/:id/stop
```
**Description**: Stop a campaign permanently

#### **Contact Management**
```http
POST /api/campaigns/:id/contacts
```
**Description**: Add contacts to campaign
**Request Body**:
```json
{
  "contacts": [
    {
      "phoneNumber": "+1234567890",
      "firstName": "John",
      "lastName": "Doe",
      "email": "john@example.com",
      "priority": 100,
      "customData": {
        "segment": "premium",
        "lastPurchase": "2024-01-15"
      }
    }
  ]
}
```

```http
DELETE /api/campaigns/:id/contacts
```
**Description**: Remove contacts from campaign
**Request Body**:
```json
{
  "contactIds": ["contact-id-1", "contact-id-2"]
}
```

#### **Campaign Analytics**
```http
GET /api/campaigns/:id/stats
```
**Description**: Get detailed campaign statistics
**Response**:
```json
{
  "success": true,
  "data": {
    "totalContacts": 1000,
    "contactsDialed": 750,
    "contactsReached": 230,
    "conversions": 45,
    "conversionRate": 19.57,
    "contactRate": 30.67,
    "statusBreakdown": {
      "pending": 250,
      "completed": 400,
      "failed": 100
    }
  }
}
```

#### **Dialer Control**
```http
POST /api/campaigns/dialer/start
```
**Description**: Start the outbound dialer engine

```http
POST /api/campaigns/dialer/stop
```
**Description**: Stop the outbound dialer engine

```http
GET /api/campaigns/dialer/status
```
**Description**: Get dialer status and active calls

### **Call Transfer System**

#### **Transfer Operations**
```http
POST /api/transfers/initiate
```
**Description**: Initiate a call transfer
**Request Body**:
```json
{
  "sessionId": "session-123",
  "transferType": "warm",
  "reason": "Technical issue requiring specialist",
  "priority": "high",
  "skillsRequired": ["technical", "api_integration"],
  "urgency": "high"
}
```

```http
GET /api/transfers/stats
```
**Description**: Get transfer statistics
**Response**:
```json
{
  "success": true,
  "data": {
    "totalTransfers": 150,
    "successfulTransfers": 142,
    "failedTransfers": 8,
    "successRate": 94.67,
    "averageTransferTime": 45000,
    "activeTransfers": 3
  }
}
```

```http
GET /api/transfers/active
```
**Description**: Get currently active transfers

#### **Agent Management**
```http
GET /api/transfers/agents/available
```
**Description**: Get available agents
**Query Parameters**:
- `skills`: Comma-separated skills (e.g., "technical,billing")
- `priority`: Priority level (low, medium, high)
- `department`: Agent department filter

```http
PUT /api/transfers/agents/:agentId/status
```
**Description**: Update agent status
**Request Body**:
```json
{
  "status": "available",
  "metadata": {
    "note": "Back from break"
  }
}
```

```http
GET /api/transfers/agents/stats
```
**Description**: Get agent system statistics

```http
GET /api/transfers/agents/:agentId/notifications
```
**Description**: Get agent notifications

### **Speech Processing**

```http
POST /api/speech/process
```
**Description**: Process speech audio
**Request Body**: Form data with audio file
**Parameters**:
- `audio`: Audio file (WAV, MP3)
- `language`: Language code (default: en-US)
- `enhancedSTT`: Use enhanced speech recognition (true/false)

### **Twilio Webhooks**

#### **Inbound Calls**
```http
POST /webhooks/twilio/voice/incoming
```
**Description**: Handle incoming call from Twilio
**Twilio Parameters**: Standard Twilio voice webhook parameters

```http
POST /webhooks/twilio/voice/gather
```
**Description**: Handle speech input during conversation
**Parameters**:
- `sessionId`: Session identifier
- Plus standard Twilio gather parameters

#### **Outbound Calls**
```http
POST /webhooks/twilio/voice/outbound
```
**Description**: Handle outbound call connection
**Parameters**:
- `sessionId`: Session identifier
- `campaignId`: Campaign identifier

```http
POST /webhooks/twilio/voice/outbound/gather
```
**Description**: Handle speech input during outbound call

#### **Call Transfers**
```http
POST /webhooks/twilio/voice/transfer
```
**Description**: Handle call transfer to agent
**Parameters**:
- `transferId`: Transfer identifier
- `agentId`: Agent identifier
- `sessionId`: Session identifier

```http
POST /webhooks/twilio/voice/conference
```
**Description**: Handle conference call setup
**Parameters**:
- `conference`: Conference room name
- `transferId`: Transfer identifier
- `role`: Participant role (customer/agent)

## 🛠️ Installation & Setup

### Prerequisites
- Node.js 18+ 
- PostgreSQL 13+
- Redis 6+
- Docker (optional)
- Twilio Account
- OpenAI API Key
- Deepgram API Key (optional)
- ElevenLabs API Key (optional)

### Environment Variables
Create a `.env` file with the following:

```env
# Server Configuration
NODE_ENV=development
PORT=3000
BASE_URL=http://localhost:3000

# Database Configuration
DATABASE_URL=postgresql://username:password@localhost:5432/voice_assistant
REDIS_URL=redis://localhost:6379

# Twilio Configuration
TWILIO_ACCOUNT_SID=your_twilio_account_sid
TWILIO_AUTH_TOKEN=your_twilio_auth_token
TWILIO_PHONE_NUMBER=+1234567890

# AI Services
OPENAI_API_KEY=your_openai_key
DEEPGRAM_API_KEY=your_deepgram_key
ELEVENLABS_API_KEY=your_elevenlabs_key

# Feature Flags
ENABLE_ENHANCED_STT=true
ENABLE_ENHANCED_TTS=true
ENABLE_VOICE_PROFILES=true

# Call Engine Settings
MAX_CONCURRENT_CALLS=10
CALL_TIMEOUT_SECONDS=30
VOICEMAIL_DETECTION=true
```

### Installation Steps

1. **Clone the repository**
```bash
git clone <repository-url>
cd Voice-Assistant
```

2. **Install dependencies**
```bash
npm install
```

3. **Set up the database**
```bash
# Create database
createdb voice_assistant

# Run migrations (if using migrations)
npm run migrate
```

4. **Start Redis**
```bash
redis-server
```

5. **Start the application**
```bash
# Development
npm run dev

# Production
npm start
```

### Docker Setup (Alternative)
```bash
# Build and run with Docker Compose
docker-compose up -d
```

## 📊 Monitoring & Analytics

### Real-time Metrics
- Active call count and queue status
- Campaign performance and conversion rates
- Agent availability and workload
- Speech recognition accuracy
- Response times and system performance

### Quality Metrics
- Conversation quality scoring
- Customer satisfaction trends
- Transfer success rates
- Call completion rates
- System reliability metrics

## 🔒 Security & Compliance

### Security Features
- Twilio webhook signature validation
- Rate limiting and DDoS protection
- Input sanitization and validation
- Secure session management
- Environment-based configuration

### Compliance Features
- DNC (Do Not Call) list support
- Call recording consent management
- Data retention policies
- GDPR/CCPA data handling
- Audit logging for regulated industries

## 🚀 Deployment

### Production Considerations
- Use PostgreSQL with connection pooling
- Configure Redis for high availability
- Set up load balancing for multiple instances
- Implement proper logging and monitoring
- Configure SSL/TLS certificates
- Set up backup and disaster recovery

### Scaling Guidelines
- Horizontal scaling with load balancers
- Database read replicas for analytics
- Redis clustering for session management
- CDN for audio file delivery
- Monitoring with Prometheus/Grafana

## 📚 Usage Examples

### Creating a Marketing Campaign
```javascript
// Create campaign
const campaign = await fetch('/api/campaigns', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: 'Product Launch Campaign',
    type: 'marketing',
    dialerType: 'progressive',
    greetingScript: 'Hi {firstName}! We have exciting news about our new product.',
    maxAttemptsPerContact: 3
  })
});

// Add contacts
await fetch(`/api/campaigns/${campaignId}/contacts`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contacts: [
      {
        phoneNumber: '+1234567890',
        firstName: 'John',
        lastName: 'Doe',
        customData: { segment: 'premium' }
      }
    ]
  })
});

// Start campaign
await fetch(`/api/campaigns/${campaignId}/start`, {
  method: 'POST'
});
```

### Initiating a Call Transfer
```javascript
const transfer = await fetch('/api/transfers/initiate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    sessionId: 'current-session-id',
    transferType: 'warm',
    reason: 'Customer needs technical support for API integration',
    priority: 'high',
    skillsRequired: ['technical', 'api_integration'],
    urgency: 'high'
  })
});
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🆘 Support

For support and questions:
- Create an issue in the GitHub repository
- Check the documentation in the `/docs` folder
- Review the API examples above

---

**Built with ❤️ using Node.js, OpenAI GPT-4, Twilio, and modern web technologies.**