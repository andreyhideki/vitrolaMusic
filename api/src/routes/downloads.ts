import { Router } from 'express';
import { downloadStatus, resumeNow } from '../services/downloader.js';

export const downloadsRouter = Router();

// Pausa dos downloads (o YouTube limitou a rede) e quantas músicas esperam na fila.
downloadsRouter.get('/status', (_req, res) => {
  res.json(downloadStatus());
});

// Encerra a pausa e tenta com uma música.
downloadsRouter.post('/resume', (_req, res) => {
  resumeNow();
  res.json(downloadStatus());
});
