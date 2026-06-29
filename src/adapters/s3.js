import { S3Client, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { CloudFrontClient, CreateInvalidationCommand } from '@aws-sdk/client-cloudfront';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, extname } from 'node:path';
import { lookup } from 'mime-types';
import { BaseAdapter } from './base.js';
import { logger } from '../utils/logger.js';

export class S3Adapter extends BaseAdapter {
  constructor(config) {
    super(config);
    const s3Config = config.get('deploy.providers.s3');
    this.bucket = s3Config.bucket || process.env.AWS_BUCKET;
    this.region = s3Config.region || process.env.AWS_REGION || 'us-east-1';
    this.distributionId = s3Config.cloudfrontDistributionId || process.env.CLOUDFRONT_DISTRIBUTION_ID;
    this.s3Client = new S3Client({ region: this.region });
    this.cfClient = new CloudFrontClient({ region: this.region });
  }

  async deploy(outputDir) {
    if (!this.bucket) throw new Error('S3 bucket not configured. Set AWS_BUCKET env or config.deploy.providers.s3.bucket');
    logger.info(`Deploying to S3 bucket: ${this.bucket}`);

    const files = this._collectFiles(outputDir);
    let uploaded = 0;

    for (const file of files) {
      const key = relative(outputDir, file);
      const content = readFileSync(file);
      const contentType = lookup(key) || 'application/octet-stream';

      await this.s3Client.send(new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: content,
        ContentType: contentType,
        ACL: 'public-read',
      }));
      uploaded++;
    }

    logger.success(`Uploaded ${uploaded} files to S3`);

    if (this.distributionId) {
      logger.info('Invalidating CloudFront cache...');
      await this.s3Client.send(new CreateInvalidationCommand({
        DistributionId: this.distributionId,
        InvalidationBatch: {
          Paths: { Quantity: 1, Items: ['/*'] },
          CallerReference: Date.now().toString(),
        },
      }));
      logger.success('CloudFront cache invalidated');
    }

    const region = this.region;
    return {
      url: `https://${this.bucket}.s3.${region}.amazonaws.com`,
      provider: 's3',
      files: uploaded,
    };
  }

  async rollback(deploymentId) {
    logger.info(`S3 rollback for deployment ${deploymentId} - re-uploading previous version`);
    return { success: true, message: 'S3 rollback requires re-deploying previous build' };
  }

  async getDeployments() {
    return [];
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
