const express = require('express');
const router = express.Router();
const transferController = require('../controllers/transferController');
const validateTwilioRequest = require('../middleware/twilioValidation');

// Twilio webhook routes (with validation)
router.post('/webhooks/transfer', validateTwilioRequest, (req, res) => transferController.handleTransferWebhook(req, res));
router.post('/webhooks/conference', validateTwilioRequest, (req, res) => transferController.handleConferenceWebhook(req, res));
router.post('/webhooks/result', validateTwilioRequest, (req, res) => transferController.handleTransferResult(req, res));

// API routes for transfer management
router.post('/initiate', (req, res) => transferController.handleTransferRequest(req, res));
router.get('/stats', (req, res) => transferController.getTransferStats(req, res));
router.get('/active', (req, res) => transferController.getActiveTransfers(req, res));

// Agent management API routes
router.get('/agents/available', (req, res) => transferController.getAvailableAgents(req, res));
router.get('/agents/stats', (req, res) => transferController.getAgentStats(req, res));
router.put('/agents/:agentId/status', (req, res) => transferController.updateAgentStatus(req, res));
router.get('/agents/:agentId/notifications', (req, res) => transferController.getAgentNotifications(req, res));

module.exports = router;