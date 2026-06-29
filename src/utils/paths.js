import { resolve, relative, dirname, basename, extname, join, sep } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';

export function ensureDir(dirPath) {
  if (!existsSync(dirPath)) {
    mkdirSync(dirPath, { recursive: true });
  }
  return dirPath;
}

export function toUrlPath(filePath, sourceDir) {
  const rel = relative(sourceDir, filePath).replace(/\\/g, '/');
  const ext = extname(rel);
  if (ext === '.md' || ext === '.markdown') {
    const name = basename(rel, ext);
    const dir = dirname(rel);
    if (name === 'index') {
      return dir === '.' ? '/' : `/${dir}/`;
    }
    return dir === '.' ? `/${name}/` : `/${dir}/${name}/`;
  }
  return '/' + rel;
}

export function outputPathFor(filePath, sourceDir, outputDir) {
  const rel = relative(sourceDir, filePath).replace(/\\/g, '/');
  const ext = extname(rel);
  if (ext === '.md' || ext === '.markdown') {
    const name = basename(rel, ext);
    const dir = dirname(rel);
    if (name === 'index') {
      return resolve(outputDir, dir, 'index.html');
    }
    return resolve(outputDir, dir, name, 'index.html');
  }
  return resolve(outputDir, rel);
}
