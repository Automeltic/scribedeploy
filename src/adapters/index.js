import { S3Adapter } from './s3.js';
import { NetlifyAdapter } from './netlify.js';
import { VercelAdapter } from './vercel.js';

export function createAdapter(provider, config) {
  switch (provider) {
    case 's3':
      return new S3Adapter(config);
    case 'netlify':
      return new NetlifyAdapter(config);
    case 'vercel':
      return new VercelAdapter(config);
    default:
      throw new Error(`Unknown provider: ${provider}. Supported: s3, netlify, vercel`);
  }
}
