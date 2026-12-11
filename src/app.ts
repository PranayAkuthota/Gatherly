import express, { type Express } from 'express';
import type { AppConfig } from './config.js';

/**
 * Application factory. Routes are added by later slices; this returns the framework instance with
 * the body parser that every JSON endpoint needs. The request body limit matches the Slice 1 rule of 10 KB.
 */
export function createApp(_config: AppConfig): Express {
  const app = express();
  app.use(express.json({ limit: '10kb' }));
  return app;
}
