import { ConfigManager } from './config.js';
import { StateStore } from './store.js';
import { BuildEngine } from './build.js';
import { PreviewServer } from './server.js';
import { PluginSystem } from '../plugins/system.js';
import { createAdapter } from '../adapters/index.js';
import { logger } from '../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';

export class ScribeDeploy {
  constructor(options = {}) {
    this.cwd = options.cwd || process.cwd();
    this.config = new ConfigManager(this.cwd);
    this.config.load();
    this.store = new StateStore(this.cwd);
    this.plugins = new PluginSystem();
    this.buildEngine = null;
    this.previewServer = null;
    this.watcher = null;
  }

  async initPlugins() {
    const pluginConfigs = this.config.get('plugins') || [];
    if (pluginConfigs.length > 0) {
      await this.plugins.loadPlugins(pluginConfigs, this.cwd);
    }
  }

  async build(incremental = true) {
    this.store.open();
    await this.initPlugins();
    this.buildEngine = new BuildEngine(this.config, this.store, this.plugins);
    const result = await this.buildEngine.build(incremental);
    this.store.close();
    return result;
  }

  async watch(incremental = true) {
    const { default: chokidar } = await import('chokidar');
    this.store.open();
    await this.initPlugins();
    this.buildEngine = new BuildEngine(this.config, this.store, this.plugins);

    await this.buildEngine.build(incremental);

    const sourceDir = resolve(this.cwd, this.config.get('sourceDir') || 'src');
    this.watcher = chokidar.watch(sourceDir, {
      ignored: /(^|[\/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    let debounceTimer = null;
    const onChange = async (filePath) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        logger.info(`Change detected: ${filePath}`);
        try {
          await this.buildEngine.build(true);
          if (this.previewServer) {
            this.previewServer.notifyReload(filePath);
          }
        } catch (err) {
          logger.error(`Build error: ${err.message}`);
        }
      }, 300);
    };

    this.watcher.on('add', onChange);
    this.watcher.on('change', onChange);
    this.watcher.on('unlink', (filePath) => {
      if (this.store) {
        this.store.removeFromCache(filePath);
      }
      onChange(filePath);
    });

    logger.info('Watching for changes...');
    return this.watcher;
  }

  async dev(port) {
    if (port) this.config.config.port = port;
    this.store.open();
    await this.initPlugins();
    this.buildEngine = new BuildEngine(this.config, this.store, this.plugins);
    await this.buildEngine.build(true);

    this.previewServer = new PreviewServer(this.config, this.buildEngine);
    await this.previewServer.start();

    const { default: chokidar } = await import('chokidar');
    const sourceDir = resolve(this.cwd, this.config.get('sourceDir') || 'src');
    this.watcher = chokidar.watch(sourceDir, {
      ignored: /(^|[\/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    let debounceTimer = null;
    this.watcher.on('all', async (event, filePath) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        logger.info(`File ${event}: ${filePath}`);
        try {
          await this.buildEngine.build(true);
          this.previewServer.notifyReload(filePath);
        } catch (err) {
          logger.error(`Build error: ${err.message}`);
        }
      }, 300);
    });

    return this.previewServer;
  }

  async deploy(provider, prod = false) {
    this.store.open();
    await this.initPlugins();
    this.buildEngine = new BuildEngine(this.config, this.store, this.plugins);
    await this.buildEngine.build(true);

    const targetProvider = provider || this.config.get('deploy.defaultProvider') || 'netlify';
    const adapter = createAdapter(targetProvider, this.config);

    if (this.plugins) {
      await this.plugins.runHook('beforeDeploy', { provider: targetProvider, outputDir: this.buildEngine.outputDir });
    }

    const result = await adapter.deploy(this.buildEngine.outputDir);

    const deployId = uuidv4();
    this.store.addDeployment(deployId, targetProvider, result.url, {
      commit: process.env.COMMIT_REF || '',
      branch: process.env.BRANCH || '',
      timestamp: new Date().toISOString(),
    });
    this.store.setConfig('lastDeployProvider', targetProvider);
    this.store.setConfig('lastDeployId', deployId);

    if (this.plugins) {
      await this.plugins.runHook('afterDeploy', { provider: targetProvider, result, deployId });
    }

    this.store.close();
    return { ...result, deployId };
  }

  async rollback(deploymentId) {
    this.store.open();
    const targetProvider = this.config.get('deploy.defaultProvider') || 'netlify';
    const adapter = createAdapter(targetProvider, this.config);

    let targetId = deploymentId;
    if (!targetId) {
      const latest = this.store.getLatestDeployment(targetProvider);
      if (!latest) throw new Error('No previous deployment found to roll back to');
      const prevDeployments = this.store.getDeployments(50);
      const idx = prevDeployments.findIndex(d => d.id === latest.id);
      if (idx < 0 || idx >= prevDeployments.length - 1) throw new Error('No previous deployment to roll back to');
      targetId = prevDeployments[idx + 1].id;
    }

    const result = await adapter.rollback(targetId);
    this.store.updateDeploymentStatus(targetId, 'rolled_back', deploymentId || null);
    this.store.close();
    return result;
  }

  async getDeployments() {
    this.store.open();
    const deployments = this.store.getDeployments(50);
    this.store.close();
    return deployments;
  }

  stop() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    if (this.previewServer) {
      this.previewServer.stop();
      this.previewServer = null;
    }
    if (this.store) {
      this.store.close();
    }
  }
}
