import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function hashContent(content) {
  return createHash('sha256').update(content).digest('hex');
}
