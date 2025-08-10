const app = require('./app');
const logger = require('./utils/logger');
const db = require('./config/database');
const redisClient = require('./config/redis');

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    // Test database connection
    await db.authenticate();
    logger.info('Database connection established successfully');

    // Test Redis connection
    await redisClient.ping();
    logger.info('Redis connection established successfully');

    // Sync database models (in development)
    if (process.env.NODE_ENV === 'development') {
      await db.sync({ alter: true });
      logger.info('Database models synchronized');
    }

    // Start the server
    const server = app.listen(PORT, () => {
      logger.info(`Voice Assistant server running on port ${PORT}`);
      logger.info(`Environment: ${process.env.NODE_ENV}`);
    });

    // Graceful shutdown
    process.on('SIGTERM', async () => {
      logger.info('SIGTERM received, shutting down gracefully');
      server.close(async () => {
        await db.close();
        await redisClient.quit();
        logger.info('Server shut down complete');
        process.exit(0);
      });
    });

    process.on('SIGINT', async () => {
      logger.info('SIGINT received, shutting down gracefully');
      server.close(async () => {
        await db.close();
        await redisClient.quit();
        logger.info('Server shut down complete');
        process.exit(0);
      });
    });

  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();