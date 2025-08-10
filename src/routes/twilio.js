const express = require('express');
const router = express.Router();
const twilioController = require('../controllers/twilioController');
const outboundCallController = require('../controllers/outboundCallController');
const transferController = require('../controllers/transferController');
const validateTwilioRequest = require('../middleware/twilioValidation');

// Apply Twilio webhook validation to all routes
router.use(validateTwilioRequest);

// Inbound voice webhook endpoints
router.post('/voice/incoming', (req, res) => twilioController.handleIncomingCall(req, res));
router.post('/voice/gather', (req, res) => twilioController.handleGatherInput(req, res));
router.post('/voice/status', (req, res) => twilioController.handleCallStatus(req, res));

// Outbound voice webhook endpoints
router.post('/voice/outbound', (req, res) => outboundCallController.handleOutboundCall(req, res));
router.post('/voice/outbound/gather', (req, res) => outboundCallController.handleOutboundGather(req, res));
router.post('/voice/outbound/status', (req, res) => outboundCallController.handleCallStatus(req, res));

// Transfer webhook endpoints
router.post('/voice/transfer', (req, res) => transferController.handleTransferWebhook(req, res));
router.post('/voice/conference', (req, res) => transferController.handleConferenceWebhook(req, res));
router.post('/voice/transfer/result', (req, res) => transferController.handleTransferResult(req, res));

// Speech recognition webhooks
router.post('/speech/transcription', (req, res) => twilioController.handleTranscription(req, res));

// Call status webhooks
router.post('/call/status', (req, res) => twilioController.handleCallStatusUpdate(req, res));

module.exports = router;