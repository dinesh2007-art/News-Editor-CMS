const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const feedController = require('../controllers/feedController');

const router = express.Router();

router.post('/generate', authenticate, authorize('editor'), feedController.generateFeed);

module.exports = router;
