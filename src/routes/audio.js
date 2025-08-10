const express = require('express');
const path = require('path');
const fs = require('fs').promises;
const logger = require('../utils/logger');

const router = express.Router();

// Serve temporary audio files
router.get('/temp/audio/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    
    // Validate filename to prevent directory traversal
    if (!/^[a-zA-Z0-9\-_.]+\.(mp3|wav|ogg)$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid filename' });
    }

    const filePath = path.join(process.cwd(), 'temp', 'audio', filename);
    
    // Check if file exists
    try {
      await fs.access(filePath);
    } catch (error) {
      return res.status(404).json({ error: 'Audio file not found' });
    }

    // Get file stats
    const stats = await fs.stat(filePath);
    
    // Set appropriate headers
    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Length': stats.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600', // Cache for 1 hour
      'Last-Modified': stats.mtime.toUTCString()
    });

    // Stream the file
    const readStream = require('fs').createReadStream(filePath);
    readStream.pipe(res);

    readStream.on('error', (error) => {
      logger.error('Error streaming audio file:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Error streaming audio file' });
      }
    });

  } catch (error) {
    logger.error('Error serving audio file:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;