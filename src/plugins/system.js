import { logger } from '../utils/logger.js';

export class PluginSystem {
  constructor() {
    this.hooks = {
      beforeParse: [],
      afterRender: [],
      beforeDeploy: [],
      afterDeploy: [],
    };
    this.plugins = [];
  }

  async loadPlugins(pluginConfigs, cwd) {
    for (const pluginRef of pluginConfigs) {
      try {
        let mod;
        if (typeof pluginRef === 'string') {
          if (pluginRef.startsWith('.')) {
            mod = await import(new URL(pluginRef, 'file://' + cwd + '/'));
          } else {
            mod = await import(pluginRef);
          }
        } else if (typeof pluginRef === 'object' && pluginRef.name) {
          mod = await import(pluginRef.name);
        }
        const plugin = mod.default || mod;
        if (typeof plugin === 'function') {
          const instance = plugin();
          this._registerPlugin(instance);
        } else if (plugin && typeof plugin.apply === 'function') {
          plugin.apply(this);
        } else if (plugin && plugin.hooks) {
          this._registerPlugin(plugin);
        }
        this.plugins.push(pluginRef);
        logger.info(`Loaded plugin: ${typeof pluginRef === 'string' ? pluginRef : pluginRef.name}`);
      } catch (err) {
        logger.warn(`Failed to load plugin: ${JSON.stringify(pluginRef)} - ${err.message}`);
      }
    }
  }

  _registerPlugin(plugin) {
    for (const [hook, fns] of Object.entries(plugin.hooks || {})) {
      if (this.hooks[hook] && Array.isArray(fns)) {
        this.hooks[hook].push(...fns);
      } else if (this.hooks[hook] && typeof fns === 'function') {
        this.hooks[hook].push(fns);
      }
    }
  }

  registerHook(hook, fn) {
    if (this.hooks[hook]) {
      this.hooks[hook].push(fn);
    }
  }

  async runHook(hook, context) {
    const fns = this.hooks[hook];
    if (!fns || fns.length === 0) return context;
    let result = context;
    for (const fn of fns) {
      try {
        result = await fn(result);
      } catch (err) {
        logger.warn(`Plugin hook "${hook}" error: ${err.message}`);
      }
    }
    return result;
  }
}
