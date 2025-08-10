const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const twilioRoutes = require('./routes/twilio');
const healthRoutes = require('./routes/health');
const audioRoutes = require('./routes/audio');
const speechRoutes = require('./routes/speech');
const campaignRoutes = require('./routes/campaigns');
const transferRoutes = require('./routes/transfers');

const app = express();

// Trust proxy for proper IP forwarding
app.set('trust proxy', 1);

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
}));

// CORS configuration
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? process.env.ALLOWED_ORIGINS?.split(',') || []
    : true,
  credentials: true,
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging middleware
app.use(morgan('combined', {
  stream: {
    write: (message) => logger.info(message.trim())
  }
}));

// Routes with debug logging 
  app.use('/health', healthRoutes);
  app.use('/webhooks/twilio', twilioRoutes);
  app.use('/api/speech', speechRoutes);  
  app.use('/api/campaigns', campaignRoutes);
  app.use('/api/transfers', transferRoutes);  
  app.use('/', audioRoutes);

// 404 handler
app.use((req, res) => {
  logger.warn("Route not found", { url: req.originalUrl });
  res.status(404).json({
    success: false,
    error: "API endpoint not found. Check the URL or refer to documentation.",
  });
});


// Global error handler
app.use(errorHandler);

module.exports = app;