import { logger } from '../utils/logger.js';

export class BaseAdapter {
  constructor(config) {
    this.config = config;
  }

  async deploy(outputDir) {
    throw new Error('deploy() must be implemented by subclass');
  }

  async rollback(deploymentId) {
    throw new Error('rollback() must be implemented by subclass');
  }

  async getDeployments() {
    throw new Error('getDeployments() must be implemented by subclass');
  }
}
