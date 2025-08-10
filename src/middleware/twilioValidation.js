const twilio = require('twilio');
const logger = require('../utils/logger');

const validateTwilioRequest = (req, res, next) => {
  // Skip validation in development if webhook secret is not set
  if (process.env.NODE_ENV === 'development' && !process.env.WEBHOOK_SECRET) {
    logger.warn('Skipping Twilio webhook validation in development mode');
    return next();
  }

  const twilioSignature = req.get('X-Twilio-Signature');
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const webhookUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}` || process.env.TWILIO_WEBHOOK_URL;

  if (!twilioSignature) {
    logger.error('Missing Twilio signature header');
    return res.status(400).json({ error: 'Missing Twilio signature' });
  }

  if (!authToken) {
    logger.error('Missing Twilio auth token');
    return res.status(500).json({ error: 'Server configuration error' });
  }

  try {
    const isValid = twilio.validateRequest(
      authToken,
      twilioSignature,
      webhookUrl,
      req.body
    );

    if (!isValid) {
      logger.error('Invalid Twilio signature', {
        signature: twilioSignature,
        url: webhookUrl,
        body: req.body
      });
      return res.status(403).json({ error: 'Invalid signature' });
    }

    next();
  } catch (error) {
    logger.error('Error validating Twilio request:', error);
    return res.status(500).json({ error: 'Validation error' });
  }
};

module.exports = validateTwilioRequest;