#!/usr/bin/env node
import { Command } from 'commander';
import { ScribeDeploy } from '../core/scribedeploy.js';
import { logger } from '../utils/logger.js';
import { initProject } from './init.js';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let pkg = { version: '1.0.0' };
try {
  const pkgPath = resolve(__dirname, '..', '..', 'package.json');
  if (existsSync(pkgPath)) {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
  }
} catch {}

const program = new Command();

program
  .name('scribedeploy')
  .description('Transform Markdown into fully styled static sites with instant preview and one-command deployment')
  .version(pkg.version);

program
  .command('init')
  .description('Scaffold a new ScribeDeploy project')
  .argument('[dir]', 'Project directory', '.')
  .option('-t, --template <template>', 'Template to use (minimal)')
  .action(async (dir, options) => {
    try {
      await initProject(dir, options.template);
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

program
  .command('dev')
  .description('Start development server with live preview')
  .option('-p, --port <port>', 'Port to use', '3000')
  .action(async (options) => {
    try {
      const sd = new ScribeDeploy();
      await sd.dev(parseInt(options.port, 10));
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

program
  .command('build')
  .description('Build the static site')
  .option('-w, --watch', 'Watch for changes and rebuild')
  .option('--no-incremental', 'Disable incremental builds (full rebuild)')
  .action(async (options) => {
    try {
      const sd = new ScribeDeploy();
      if (options.watch) {
        await sd.watch(options.incremental !== false);
        process.on('SIGINT', () => { sd.stop(); process.exit(0); });
      } else {
        const result = await sd.build(options.incremental !== false);
        logger.info(`Built ${result.total} files (${result.changed} changed) in ${result.duration}ms`);
      }
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

program
  .command('deploy')
  .description('Deploy the site to a provider')
  .option('-p, --provider <provider>', 'Deployment provider (s3, netlify, vercel)')
  .option('--prod', 'Deploy to production (Vercel)')
  .action(async (options) => {
    try {
      const sd = new ScribeDeploy();
      const result = await sd.deploy(options.provider, options.prod);
      logger.success(`Deployed to ${result.provider}: ${result.url}`);
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

program
  .command('rollback')
  .description('Rollback to a previous deployment')
  .argument('[id]', 'Deployment ID to rollback to')
  .action(async (id) => {
    try {
      const sd = new ScribeDeploy();
      const result = await sd.rollback(id);
      logger.success(`Rollback successful: ${result.url || result.message}`);
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

program
  .command('list-deployments')
  .description('List deployment history')
  .action(async () => {
    try {
      const sd = new ScribeDeploy();
      const deployments = await sd.getDeployments();
      if (deployments.length === 0) {
        logger.info('No deployments found');
        return;
      }
      for (const d of deployments) {
        const date = new Date(d.created_at).toLocaleString();
        logger.info(`[${d.id.slice(0, 8)}] ${d.provider} - ${d.status} - ${date} - ${d.deploy_url || ''}`);
      }
    } catch (err) {
      logger.error(err.message);
      process.exit(1);
    }
  });

program.parse(process.argv);
