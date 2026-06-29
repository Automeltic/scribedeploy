import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { logger } from '../utils/logger.js';

const DEFAULT_CONFIG = `export default {
  sourceDir: 'src',
  outputDir: 'dist',
  site: {
    title: 'My ScribeDeploy Site',
    description: 'Built with ScribeDeploy - a zero-config static site generator',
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
};
`;

const SAMPLE_INDEX = `---
title: Welcome to ScribeDeploy
date: 2025-01-01
description: Your first page built with ScribeDeploy
tags: [getting-started]
---

# Welcome to ScribeDeploy

ScribeDeploy transforms Markdown into fully styled static sites with instant preview, incremental builds, and one-command deployment.

## Quick Start

1. Write Markdown files in the \`src\` directory
2. Run \`npx scribedeploy dev\` for live preview
3. Run \`npx scribedeploy build\` to generate the static site
4. Run \`npx scribedeploy deploy\` to publish

## Features

- **Zero Config** - Start with sensible defaults
- **Markdown to HTML** - Full GFM support with syntax highlighting
- **Live Preview** - Hot reload on file changes
- **Incremental Builds** - Only rebuilds changed pages
- **Asset Pipeline** - CSS/JS bundling and minification
- **Image Optimization** - Automatic resizing and WebP conversion
- **One-Command Deploy** - S3, Netlify, or Vercel
- **Rollback Support** - Revert to previous deployments

## Code Example

\`\`\`javascript
import { ScribeDeploy } from 'scribedeploy';

const sd = new ScribeDeploy();
await sd.build();
await sd.deploy('netlify');
\`\`\`

> Start building your site today with ScribeDeploy!
`;

const SAMPLE_ABOUT = `---
title: About
date: 2025-01-01
description: Learn more about ScribeDeploy
tags: [about]
---

# About ScribeDeploy

ScribeDeploy is a Node.js command-line tool that eliminates the friction between writing Markdown and publishing a polished static site.

## Why ScribeDeploy?

- **No build tool configuration** - Just write Markdown
- **Instant feedback** - Watch mode with live reload
- **Deploy anywhere** - S3, Netlify, or Vercel
- **CI/CD ready** - Built-in Git hooks support

## How It Works

1. Write your content in Markdown with frontmatter
2. ScribeDeploy converts it to HTML using the unified/remark ecosystem
3. Assets are bundled and optimized automatically
4. The site is served locally for preview or deployed to your provider of choice
`;

const SAMPLE_BLOG = `---
title: Hello World
date: 2025-01-15
description: The first blog post on my new ScribeDeploy site
tags: [blog, hello-world]
---

# Hello World!

This is my first blog post powered by ScribeDeploy.

## Why I chose ScribeDeploy

I wanted a simple way to publish Markdown content without configuring complex build tools. ScribeDeploy gave me:

- A clean, responsive theme out of the box
- Live reload during development
- One-command deployment to my hosting provider

## What's next

I'll be writing more about my experiences with static site generation and sharing tips for getting the most out of ScribeDeploy.

Stay tuned for more content!
`;

const GITIGNORE = `node_modules/
dist/
.scribedeploy/
.env
*.log
.DS_Store
`;

const ENV_EXAMPLE = `# ScribeDeploy Environment Configuration
# Copy this file to .env and fill in your values

# Site Configuration
# SCRIBEDEPLOY_SOURCE_DIR=src
# SCRIBEDEPLOY_OUTPUT_DIR=dist
# SCRIBEDEPLOY_SITE_TITLE=My Site
# SCRIBEDEPLOY_BASE_URL=https://example.com
# SCRIBEDEPLOY_PORT=3000

# AWS S3 Deployment
# AWS_ACCESS_KEY_ID=your-access-key
# AWS_SECRET_ACCESS_KEY=your-secret-key
# AWS_BUCKET=my-site-bucket
# AWS_REGION=us-east-1
# CLOUDFRONT_DISTRIBUTION_ID=E123EXAMPLE

# Netlify Deployment
# NETLIFY_SITE_ID=your-netlify-site-id
# NETLIFY_AUTH_TOKEN=your-netlify-personal-access-token

# Vercel Deployment
# VERCEL_PROJECT_ID=prj_xxxxxxxxxxxx
# VERCEL_TOKEN=your-vercel-token

# General
# SCRIBEDEPLOY_DEFAULT_PROVIDER=netlify
`;

export async function initProject(dir, template) {
  const projectDir = resolve(process.cwd(), dir);

  if (!existsSync(projectDir)) {
    mkdirSync(projectDir, { recursive: true });
  }

  const srcDir = resolve(projectDir, 'src');
  const assetsCssDir = resolve(projectDir, 'src', 'assets', 'css');
  const assetsJsDir = resolve(projectDir, 'src', 'assets', 'js');
  const assetsImgDir = resolve(projectDir, 'src', 'assets', 'img');

  mkdirSync(srcDir, { recursive: true });
  mkdirSync(assetsCssDir, { recursive: true });
  mkdirSync(assetsJsDir, { recursive: true });
  mkdirSync(assetsImgDir, { recursive: true });

  writeFileSync(resolve(projectDir, 'scribedeploy.config.js'), DEFAULT_CONFIG);
  writeFileSync(resolve(projectDir, '.gitignore'), GITIGNORE);
  writeFileSync(resolve(projectDir, '.env.example'), ENV_EXAMPLE);
  writeFileSync(resolve(srcDir, 'index.md'), SAMPLE_INDEX);
  writeFileSync(resolve(srcDir, 'about.md'), SAMPLE_ABOUT);
  writeFileSync(resolve(srcDir, 'blog.md'), SAMPLE_BLOG);

  logger.success(`Project initialized in ${projectDir}`);
  logger.info('Run `scribedeploy dev` to start the development server');
  logger.info('Run `scribedeploy build` to build the static site');
  logger.info('Run `scribedeploy deploy` to deploy to your provider');
}
