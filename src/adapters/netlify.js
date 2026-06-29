import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { BaseAdapter } from './base.js';
import { logger } from '../utils/logger.js';

export class NetlifyAdapter extends BaseAdapter {
  constructor(config) {
    super(config);
    const netlifyConfig = config.get('deploy.providers.netlify');
    this.siteId = netlifyConfig.siteId || process.env.NETLIFY_SITE_ID;
    this.accessToken = netlifyConfig.personalAccessToken || process.env.NETLIFY_AUTH_TOKEN;
  }

  async deploy(outputDir) {
    if (!this.accessToken) throw new Error('Netlify access token not configured. Set NETLIFY_AUTH_TOKEN env var.');
    if (!this.siteId) throw new Error('Netlify site ID not configured. Set NETLIFY_SITE_ID env var.');

    logger.info('Deploying to Netlify...');

    const files = this._collectFiles(outputDir);
    const fileMap = {};
    for (const file of files) {
      const key = relative(outputDir, file);
      fileMap[key] = readFileSync(file).toString('base64');
    }

    const body = JSON.stringify({
      files: fileMap,
      site_id: this.siteId,
    });

    const response = await fetch(`https://api.netlify.com/api/v1/sites/${this.siteId}/deploys`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body,
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(`Netlify deploy failed: ${err}`);
    }

    const result = await response.json();
    logger.success(`Deployed to Netlify: ${result.deploy_url || result.ssl_url || result.url}`);

    return {
      url: result.deploy_url || result.ssl_url || result.url,
      provider: 'netlify',
      deployId: result.id,
    };
  }

  async rollback(deploymentId) {
    logger.info(`Rolling back Netlify deploy ${deploymentId}...`);
    const response = await fetch(`https://api.netlify.com/api/v1/deploys/${deploymentId}/restore`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
      },
    });
    if (!response.ok) throw new Error(`Netlify rollback failed: ${await response.text()}`);
    const result = await response.json();
    return { success: true, url: result.deploy_url || result.ssl_url || result.url };
  }

  async getDeployments() {
    if (!this.accessToken || !this.siteId) return [];
    const response = await fetch(`https://api.netlify.com/api/v1/sites/${this.siteId}/deploys`, {
      headers: { 'Authorization': `Bearer ${this.accessToken}` },
    });
    if (!response.ok) return [];
    return await response.json();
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
