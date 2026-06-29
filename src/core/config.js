import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULTS = {
  sourceDir: 'src',
  outputDir: 'dist',
  site: {
    title: 'My Site',
    description: 'Built with ScribeDeploy',
    baseUrl: 'http://localhost:3000',
    language: 'en',
  },
  theme: {
    name: 'minimal',
    customPath: null,
  },
  build: {
    incremental: true,
    minify: true,
    optimizeImages: true,
    syntaxHighlight: 'prism',
    search: false,
    rss: false,
    sitemap: true,
  },
  deploy: {
    defaultProvider: 'netlify',
    providers: {
      s3: {
        bucket: '',
        region: 'us-east-1',
        cloudfrontDistributionId: '',
      },
      netlify: {
        siteId: '',
        personalAccessToken: '',
      },
      vercel: {
        projectId: '',
        token: '',
      },
    },
  },
  plugins: [],
  port: 3000,
};

export class ConfigManager {
  constructor(cwd) {
    this.cwd = cwd || process.cwd();
    this.config = { ...DEFAULTS };
    this.loaded = false;
  }

  load() {
    const candidates = [
      'scribedeploy.config.js',
      'scribedeploy.config.json',
      'scribedeploy.config.mjs',
    ];
    for (const name of candidates) {
      const fullPath = resolve(this.cwd, name);
      if (existsSync(fullPath)) {
        this._loadFile(fullPath);
        break;
      }
    }
    this._applyEnvOverrides();
    this.loaded = true;
    return this.config;
  }

  _loadFile(filePath) {
    const ext = filePath.split('.').pop();
    if (ext === 'json') {
      const raw = readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      this._merge(parsed);
    } else {
      let mod;
      try {
        mod = import(filePath);
      } catch {
        mod = import('file://' + filePath);
      }
      mod.then((m) => {
        const exported = m.default || m;
        this._merge(exported);
      }).catch(() => {
        const raw = readFileSync(filePath, 'utf-8');
        const fn = new Function('module', 'exports', 'require', raw);
        const exp = {};
        fn({ exports: exp }, exp, (p) => {
          if (p.startsWith('.')) return require(resolve(dirname(filePath), p));
          return require(p);
        });
        this._merge(exp.default || exp);
      });
    }
  }

  _merge(userConfig) {
    this.config = deepMerge(this.config, userConfig);
  }

  _applyEnvOverrides() {
    if (process.env.SCRIBEDEPLOY_SOURCE_DIR) this.config.sourceDir = process.env.SCRIBEDEPLOY_SOURCE_DIR;
    if (process.env.SCRIBEDEPLOY_OUTPUT_DIR) this.config.outputDir = process.env.SCRIBEDEPLOY_OUTPUT_DIR;
    if (process.env.SCRIBEDEPLOY_SITE_TITLE) this.config.site.title = process.env.SCRIBEDEPLOY_SITE_TITLE;
    if (process.env.SCRIBEDEPLOY_BASE_URL) this.config.site.baseUrl = process.env.SCRIBEDEPLOY_BASE_URL;
    if (process.env.SCRIBEDEPLOY_PORT) this.config.port = parseInt(process.env.SCRIBEDEPLOY_PORT, 10);
    if (process.env.SCRIBEDEPLOY_DEFAULT_PROVIDER) this.config.deploy.defaultProvider = process.env.SCRIBEDEPLOY_DEFAULT_PROVIDER;
    if (process.env.AWS_BUCKET) this.config.deploy.providers.s3.bucket = process.env.AWS_BUCKET;
    if (process.env.AWS_REGION) this.config.deploy.providers.s3.region = process.env.AWS_REGION;
    if (process.env.CLOUDFRONT_DISTRIBUTION_ID) this.config.deploy.providers.s3.cloudfrontDistributionId = process.env.CLOUDFRONT_DISTRIBUTION_ID;
    if (process.env.NETLIFY_SITE_ID) this.config.deploy.providers.netlify.siteId = process.env.NETLIFY_SITE_ID;
    if (process.env.NETLIFY_AUTH_TOKEN) this.config.deploy.providers.netlify.personalAccessToken = process.env.NETLIFY_AUTH_TOKEN;
    if (process.env.VERCEL_PROJECT_ID) this.config.deploy.providers.vercel.projectId = process.env.VERCEL_PROJECT_ID;
    if (process.env.VERCEL_TOKEN) this.config.deploy.providers.vercel.token = process.env.VERCEL_TOKEN;
  }

  get(key) {
    const keys = key.split('.');
    let val = this.config;
    for (const k of keys) {
      if (val == null) return undefined;
      val = val[k];
    }
    return val;
  }

  getEffective() {
    return JSON.parse(JSON.stringify(this.config));
  }
}

function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      result[key] = deepMerge(result[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}
