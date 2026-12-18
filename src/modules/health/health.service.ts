import { healthRepository } from './health.repository.js';

export const healthService = {
  async check() {
    try {
      await healthRepository.ping();
      return {
        healthy: true,
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      return {
        healthy: false,
        status: 'degraded',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      };
    }
  },
};
