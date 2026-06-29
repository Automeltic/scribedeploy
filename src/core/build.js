import { readFileSync, readdirSync, statSync, existsSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, relative, extname, dirname, basename, join, sep } from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import rehypeHighlight from 'rehype-highlight';
import frontMatter from 'front-matter';
import { visit } from 'unist-util-visit';
import ejs from 'ejs';
import * as esbuild from 'esbuild';
import { transform as lightningTransform } from 'lightningcss';
import sharp from 'sharp';
import { sha256 } from '../utils/hash.js';
import { ensureDir, outputPathFor, toUrlPath } from '../utils/paths.js';
import { logger } from '../utils/logger.js';

export class BuildEngine {
  constructor(config, store, pluginSystem) {
    this.config = config;
    this.store = store;
    this.plugins = pluginSystem;
    this.sourceDir = resolve(config.cwd || process.cwd(), config.get('sourceDir') || 'src');
    this.outputDir = resolve(config.cwd || process.cwd(), config.get('outputDir') || 'dist');
    this.themeDir = this._resolveThemeDir();
    this.parsedFiles = new Map();
  }

  _resolveThemeDir() {
    const customPath = this.config.get('theme.customPath');
    if (customPath && existsSync(resolve(this.config.cwd, customPath))) {
      return resolve(this.config.cwd, customPath);
    }
    const builtIn = resolve(new URL('.', import.meta.url).pathname, '..', 'theme');
    if (existsSync(builtIn)) return builtIn;
    return resolve(this.config.cwd, 'node_modules', 'scribedeploy', 'src', 'theme');
  }

  async build(incremental = true) {
    logger.info('Starting build...');
    ensureDir(this.outputDir);

    const startTime = Date.now();
    const sourceFiles = this._collectSourceFiles();
    const changedFiles = [];
    const allFiles = [];

    for (const file of sourceFiles) {
      const hash = sha256(file);
      const cachedHash = this.store ? this.store.getCachedHash(file) : null;
      const needsRebuild = !incremental || !cachedHash || cachedHash !== hash;
      allFiles.push({ file, hash, needsRebuild });
      if (needsRebuild) changedFiles.push({ file, hash });
    }

    if (changedFiles.length === 0 && incremental) {
      logger.info('All files up to date. Nothing to build.');
      return { total: allFiles.length, changed: 0, duration: Date.now() - startTime };
    }

    if (changedFiles.length > 0) {
      logger.info(`Building ${changedFiles.length} file(s)...`);
    }

    const template = this._loadTemplate();
    const globalCtx = await this._buildGlobalContext();

    for (const { file, hash } of changedFiles) {
      await this._buildFile(file, hash, template, globalCtx);
    }

    await this._buildAssets();
    if (this.config.get('build.sitemap')) await this._buildSitemap(allFiles);
    if (this.config.get('build.rss')) await this._buildRss(allFiles);
    if (this.config.get('build.search')) await this._buildSearchIndex(allFiles);

    const duration = Date.now() - startTime;
    logger.success(`Build complete: ${changedFiles.length} file(s) built in ${duration}ms`);
    return { total: allFiles.length, changed: changedFiles.length, duration };
  }

  _collectSourceFiles() {
    const files = [];
    const walk = (dir) => {
      let entries;
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = resolve(dir, entry);
        const stat = statSync(full);
        if (stat.isDirectory()) {
          if (!entry.startsWith('.')) walk(full);
        } else {
          const ext = extname(entry).toLowerCase();
          if (['.md', '.markdown', '.html', '.css', '.js', '.mjs', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.json', '.xml'].includes(ext)) {
            files.push(full);
          }
        }
      }
    };
    if (existsSync(this.sourceDir)) walk(this.sourceDir);
    return files;
  }

  _loadTemplate() {
    const templatePath = resolve(this.themeDir, 'templates', 'page.ejs');
    if (!existsSync(templatePath)) {
      throw new Error(`Template not found: ${templatePath}`);
    }
    return readFileSync(templatePath, 'utf-8');
  }

  async _buildGlobalContext() {
    const pages = [];
    const sourceFiles = this._collectSourceFiles().filter(f => /\.md$/i.test(f));
    for (const file of sourceFiles) {
      const raw = readFileSync(file, 'utf-8');
      const fm = frontMatter(raw);
      const urlPath = toUrlPath(file, this.sourceDir);
      pages.push({
        url: urlPath,
        title: fm.attributes?.title || basename(file, extname(file)),
        date: fm.attributes?.date || null,
        tags: fm.attributes?.tags || [],
        draft: fm.attributes?.draft || false,
      });
    }
    pages.sort((a, b) => {
      if (a.date && b.date) return new Date(b.date) - new Date(a.date);
      return a.url.localeCompare(b.url);
    });
    return {
      site: this.config.get('site'),
      pages,
      navigation: this._buildNavigation(pages),
      currentYear: new Date().getFullYear(),
    };
  }

  _buildNavigation(pages) {
    const nav = [];
    const dirs = new Set();
    for (const p of pages) {
      const parts = p.url.split('/').filter(Boolean);
      if (parts.length > 1) {
        dirs.add(parts[0]);
      }
    }
    for (const dir of dirs) {
      const children = pages.filter(p => p.url.startsWith('/' + dir));
      nav.push({ label: dir.charAt(0).toUpperCase() + dir.slice(1), path: '/' + dir + '/', children });
    }
    const rootPages = pages.filter(p => {
      const parts = p.url.split('/').filter(Boolean);
      return parts.length <= 1;
    });
    for (const p of rootPages) {
      nav.push({ label: p.title, path: p.url, children: [] });
    }
    return nav;
  }

  async _buildFile(filePath, hash, template, globalCtx) {
    const raw = readFileSync(filePath, 'utf-8');
    const fm = frontMatter(raw);
    const body = fm.body;
    const frontmatter = fm.attributes || {};

    if (frontmatter.draft) {
      logger.info(`Skipping draft: ${filePath}`);
      return;
    }

    if (this.plugins) {
      await this.plugins.runHook('beforeParse', { filePath, raw, frontmatter });
    }

    const html = await this._renderMarkdown(body);

    let content = html;
    if (this.plugins) {
      content = await this.plugins.runHook('afterRender', { filePath, content: html, frontmatter }) || html;
    }

    const urlPath = toUrlPath(filePath, this.sourceDir);
    const pageCtx = {
      ...globalCtx,
      page: {
        ...frontmatter,
        url: urlPath,
        content,
        filePath: relative(this.sourceDir, filePath),
      },
      currentPage: urlPath,
    };

    const rendered = ejs.render(template, pageCtx, { rmWhitespace: true });
    const outputPath = outputPathFor(filePath, this.sourceDir, this.outputDir);
    ensureDir(dirname(outputPath));
    writeFileSync(outputPath, rendered);

    if (this.store) {
      const deps = this._computeDependencies(filePath);
      this.store.setCachedHash(filePath, hash, deps);
    }

    this.parsedFiles.set(filePath, { html, frontmatter, urlPath });
  }

  async _renderMarkdown(md) {
    const result = await unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkFrontmatter)
      .use(() => (tree) => {
        visit(tree, 'yaml', (node, index, parent) => {
          if (parent) parent.children.splice(index, 1);
        });
      })
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(this.config.get('build.syntaxHighlight') ? rehypeHighlight : () => (tree) => tree)
      .use(rehypeStringify, { allowDangerousHtml: true })
      .process(md);
    return String(result);
  }

  _computeDependencies(filePath) {
    const deps = [];
    const templatePath = resolve(this.themeDir, 'templates', 'page.ejs');
    if (existsSync(templatePath)) deps.push(templatePath);
    const layoutPath = resolve(this.themeDir, 'templates', 'layout.ejs');
    if (existsSync(layoutPath)) deps.push(layoutPath);
    return deps;
  }

  async _buildAssets() {
    const cssDir = resolve(this.sourceDir, 'assets', 'css');
    const jsDir = resolve(this.sourceDir, 'assets', 'js');
    const imgDir = resolve(this.sourceDir, 'assets', 'img');
    const outputCssDir = resolve(this.outputDir, 'assets', 'css');
    const outputJsDir = resolve(this.outputDir, 'assets', 'js');
    const outputImgDir = resolve(this.outputDir, 'assets', 'img');

    const themeCssDir = resolve(this.themeDir, 'assets', 'css');
    const themeJsDir = resolve(this.themeDir, 'assets', 'js');

    ensureDir(outputCssDir);
    ensureDir(outputJsDir);
    ensureDir(outputImgDir);

    const cssFiles = [];
    if (existsSync(themeCssDir)) {
      for (const f of readdirSync(themeCssDir)) {
        if (f.endsWith('.css')) cssFiles.push(resolve(themeCssDir, f));
      }
    }
    if (existsSync(cssDir)) {
      for (const f of readdirSync(cssDir)) {
        if (f.endsWith('.css')) cssFiles.push(resolve(cssDir, f));
      }
    }

    if (cssFiles.length > 0) {
      try {
        const combined = cssFiles.map(f => readFileSync(f, 'utf-8')).join('\n');
        if (this.config.get('build.minify')) {
          const result = lightningTransform({
            code: Buffer.from(combined),
            minify: true,
          });
          writeFileSync(resolve(outputCssDir, 'style.css'), result.code);
        } else {
          writeFileSync(resolve(outputCssDir, 'style.css'), combined);
        }
        logger.info('CSS built');
      } catch (err) {
        logger.warn(`CSS build warning: ${err.message}`);
        const combined = cssFiles.map(f => readFileSync(f, 'utf-8')).join('\n');
        writeFileSync(resolve(outputCssDir, 'style.css'), combined);
      }
    }

    const jsFiles = [];
    if (existsSync(themeJsDir)) {
      for (const f of readdirSync(themeJsDir)) {
        if (f.endsWith('.js')) jsFiles.push(resolve(themeJsDir, f));
      }
    }
    if (existsSync(jsDir)) {
      for (const f of readdirSync(jsDir)) {
        if (f.endsWith('.js')) jsFiles.push(resolve(jsDir, f));
      }
    }

    if (jsFiles.length > 0) {
      try {
        const result = await esbuild.build({
          entryPoints: jsFiles,
          bundle: true,
          minify: this.config.get('build.minify'),
          outfile: resolve(outputJsDir, 'app.js'),
          write: true,
        });
        logger.info('JS built');
      } catch (err) {
        logger.warn(`JS build warning: ${err.message}`);
        const combined = jsFiles.map(f => readFileSync(f, 'utf-8')).join('\n');
        writeFileSync(resolve(outputJsDir, 'app.js'), combined);
      }
    }

    if (existsSync(imgDir) && this.config.get('build.optimizeImages')) {
      for (const f of readdirSync(imgDir)) {
        const ext = extname(f).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
          try {
            const img = sharp(resolve(imgDir, f));
            const meta = await img.metadata();
            if (meta.width > 1920) {
              await img.resize(1920).toFile(resolve(outputImgDir, f));
            } else {
              copyFileSync(resolve(imgDir, f), resolve(outputImgDir, f));
            }
            if (ext !== '.webp') {
              await sharp(resolve(imgDir, f)).webp({ quality: 80 }).toFile(resolve(outputImgDir, f.replace(ext, '.webp')));
            }
          } catch (err) {
            logger.warn(`Image optimization failed for ${f}: ${err.message}`);
            copyFileSync(resolve(imgDir, f), resolve(outputImgDir, f));
          }
        } else {
          copyFileSync(resolve(imgDir, f), resolve(outputImgDir, f));
        }
      }
      logger.info('Images optimized');
    } else if (existsSync(imgDir)) {
      for (const f of readdirSync(imgDir)) {
        copyFileSync(resolve(imgDir, f), resolve(outputImgDir, f));
      }
    }

    const themeAssetsDir = resolve(this.themeDir, 'assets');
    if (existsSync(themeAssetsDir)) {
      this._copyAssetsRecursive(themeAssetsDir, this.outputDir);
    }
  }

  _copyAssetsRecursive(src, dest) {
    for (const entry of readdirSync(src)) {
      const srcPath = resolve(src, entry);
      const destPath = resolve(dest, entry);
      const stat = statSync(srcPath);
      if (stat.isDirectory()) {
        if (!entry.startsWith('.')) {
          ensureDir(destPath);
          this._copyAssetsRecursive(srcPath, destPath);
        }
      } else {
        if (!existsSync(destPath)) {
          copyFileSync(srcPath, destPath);
        }
      }
    }
  }

  async _buildSitemap(allFiles) {
    const pages = allFiles
      .filter(f => /\.md$/i.test(f.file))
      .map(f => ({
        url: toUrlPath(f.file, this.sourceDir),
        lastmod: new Date(statSync(f.file).mtime).toISOString(),
      }));
    const baseUrl = this.config.get('site.baseUrl') || '';
    const urls = pages.map(p => `
  <url>
    <loc>${baseUrl}${p.url}</loc>
    <lastmod>${p.lastmod}</lastmod>
  </url>`).join('');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}
</urlset>`;
    writeFileSync(resolve(this.outputDir, 'sitemap.xml'), xml);
    logger.info('Sitemap generated');
  }

  async _buildRss(allFiles) {
    const pages = allFiles
      .filter(f => /\.md$/i.test(f.file))
      .map(f => {
        const raw = readFileSync(f.file, 'utf-8');
        const fm = frontMatter(raw);
        return {
          url: toUrlPath(f.file, this.sourceDir),
          title: fm.attributes?.title || basename(f.file, extname(f.file)),
          date: fm.attributes?.date ? new Date(fm.attributes.date).toUTCString() : new Date(statSync(f.file).mtime).toUTCString(),
          description: fm.attributes?.description || '',
        };
      })
      .filter(p => p.date)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    const baseUrl = this.config.get('site.baseUrl') || '';
    const items = pages.map(p => `
  <item>
    <title>${this._escapeXml(p.title)}</title>
    <link>${baseUrl}${p.url}</link>
    <description>${this._escapeXml(p.description)}</description>
    <pubDate>${p.date}</pubDate>
  </item>`).join('');
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${this._escapeXml(this.config.get('site.title'))}</title>
    <description>${this._escapeXml(this.config.get('site.description'))}</description>
    <link>${baseUrl}</link>
    <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml"/>
    ${items}
  </channel>
</rss>`;
    writeFileSync(resolve(this.outputDir, 'rss.xml'), rss);
    logger.info('RSS feed generated');
  }

  async _buildSearchIndex(allFiles) {
    const entries = allFiles
      .filter(f => /\.md$/i.test(f.file))
      .map(f => {
        const raw = readFileSync(f.file, 'utf-8');
        const fm = frontMatter(raw);
        const body = fm.body;
        const text = body.replace(/[#*`~\[\]()>|_-]/g, ' ').replace(/\s+/g, ' ').trim();
        return {
          url: toUrlPath(f.file, this.sourceDir),
          title: fm.attributes?.title || basename(f.file, extname(f.file)),
          text: text.substring(0, 500),
          tags: fm.attributes?.tags || [],
        };
      });
    writeFileSync(resolve(this.outputDir, 'search.json'), JSON.stringify(entries));
    logger.info('Search index generated');
  }

  _escapeXml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
