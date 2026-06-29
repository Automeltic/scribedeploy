import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { BaseAdapter } from './base.js';
import { logger } from '../utils/logger.js';

export class VercelAdapter extends BaseAdapter {
  constructor(config) {
    super(config);
    const vercelConfig = config.get('deploy.providers.vercel');
    this.projectId = vercelConfig.projectId || process.env.VERCEL_PROJECT_ID;
    this.token = vercelConfig.token || process.env.VERCEL_TOKEN;
  }

  async deploy(outputDir) {
    if (!this.token) throw new Error('Vercel token not configured. Set VERCEL_TOKEN env var.');
    if (!this.projectId) throw new Error('Vercel project ID not configured. Set VERCEL_PROJECT_ID env var.');

    logger.info('Deploying to Vercel...');

    const files = this._collectFiles(outputDir);
    const fileMap = {};
    for (const file of files) {
      const key = relative(outputDir, file);
      fileMap[key] = readFileSync(file).toString('base64');
    }

    const body = JSON.stringify({
      name: this.projectId,
      deployment: {
        files: Object.entries(fileMap).map(([name, data]) => ({
          file: name,
          data,
          encoding: 'base64',
        })),
        projectSettings: {
          framework: null,
        },
      },
    });

    const response = await fetch(`https://api.vercel.com/v13/deployments`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: this.projectId,
        files: Object.entries(fileMap).map(([name, data]) => ({
          file: name,
          data,
          encoding: 'base64',
        })),
        projectId: this.projectId,
        target: 'production',
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Vercel deploy failed: ${err}`);
    }

    const result = await response.json();
    const url = result.url ? `https://${result.url}` : result.deployUrl || result.alias?.[0] || '';
    logger.success(`Deployed to Vercel: ${url}`);

    return {
      url,
      provider: 'vercel',
      deployId: result.id || result.uid,
    };
  }

  async rollback(deploymentId) {
    logger.info(`Rolling back Vercel deploy ${deploymentId}...`);
    const response = await fetch(`https://api.vercel.com/v13/deployments/${deploymentId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ target: 'production' }),
    });
    if (!response.ok) throw new Error(`Vercel rollback failed: ${await response.text()}`);
    return { success: true };
  }

  async getDeployments() {
    if (!this.token) return [];
    const response = await fetch(`https://api.vercel.com/v13/deployments`, {
      headers: { 'Authorization': `Bearer ${this.token}` },
    });
    if (!response.ok) return [];
    const data = await response.json();
    return data.deployments || [];
  }

  _collectFiles(dir) {
    const files = [];
    const walk = (d) => {
      for (const entry of readdirSync(d)) {
        const full = resolve(d, entry);
        const stat = statSync(full);
        if (stat.isDirectory()) walk(full);
        else files.push(full);
      }
    };
    walk(dir);
    return files;
  }
}
