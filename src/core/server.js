import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { logger } from '../utils/logger.js';

export class PreviewServer {
  constructor(config, buildEngine) {
    this.config = config;
    this.buildEngine = buildEngine;
    this.app = express();
    this.httpServer = createServer(this.app);
    this.io = new Server(this.httpServer, { cors: { origin: '*' } });
    this.port = config.get('port') || 3000;
    this.outputDir = buildEngine.outputDir;
    this._setupRoutes();
    this._setupWebSocket();
  }

  _setupRoutes() {
    this.app.use(express.static(this.outputDir, {
      extensions: ['html'],
      index: 'index.html',
    }));

    this.app.get('/scribedeploy-status', (req, res) => {
      res.json({
        status: 'running',
        buildId: Date.now().toString(36),
        files: [],
      });
    });

    this.app.post('/scribedeploy-rebuild', async (req, res) => {
      try {
        await this.buildEngine.build(true);
        this.io.emit('reload', { type: 'full' });
        res.json({ success: true });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    });

    this.app.get('/scribedeploy-config', (req, res) => {
      res.json(this.config.getEffective());
    });

    this.app.get('*', (req, res) => {
      const filePath = resolve(this.outputDir, req.path === '/' ? 'index.html' : req.path.slice(1));
      if (existsSync(filePath)) {
        res.sendFile(filePath);
      } else {
        const htmlPath = filePath.endsWith('.html') ? filePath : filePath + '.html';
        if (existsSync(htmlPath)) {
          res.sendFile(htmlPath);
        } else {
          const indexPath = resolve(filePath, 'index.html');
          if (existsSync(indexPath)) {
            res.sendFile(indexPath);
          } else {
            res.status(404).send('Not found');
          }
        }
      }
    });
  }

  _setupWebSocket() {
    this.io.on('connection', (socket) => {
      logger.debug(`Client connected: ${socket.id}`);
      socket.on('disconnect', () => {
        logger.debug(`Client disconnected: ${socket.id}`);
      });
    });
  }

  notifyReload(filePath) {
    this.io.emit('reload', { type: 'file', path: filePath });
  }

  async start() {
    return new Promise((resolve, reject) => {
      this.httpServer.listen(this.port, () => {
        logger.success(`Preview server running at http://localhost:${this.port}`);
        resolve(this.port);
      });
      this.httpServer.on('error', reject);
    });
  }

  stop() {
    this.io.close();
    this.httpServer.close();
  }
}
