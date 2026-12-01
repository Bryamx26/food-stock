import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import type { DB } from './db';
import { ingredientInput, recipeInput, settingsInput } from './schemas';
import { FoodCostService, HttpError } from './service';

function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Identificador no válido');
  return id;
}

export function createApp(db: DB, opts: { staticDir?: string } = {}) {
  const service = new FoodCostService(db);
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const api = express.Router();

  api.get('/health', (_req, res) => res.json({ ok: true }));

  api.get('/settings', (_req, res) => res.json(service.getSettings()));
  api.put('/settings', (req, res) => res.json(service.updateSettings(settingsInput.parse(req.body))));

  api.get('/ingredients', (_req, res) => res.json(service.listIngredients()));
  api.get('/ingredients/:id', (req, res) => res.json(service.getIngredient(idParam(req))));
  api.post('/ingredients', (req, res) => res.status(201).json(service.createIngredient(ingredientInput.parse(req.body))));
  api.put('/ingredients/:id', (req, res) => res.json(service.updateIngredient(idParam(req), ingredientInput.parse(req.body))));
  api.delete('/ingredients/:id', (req, res) => {
    service.deleteIngredient(idParam(req));
    res.status(204).end();
  });

  api.get('/recipes', (_req, res) => res.json(service.listRecipes()));
  api.get('/recipes/:id', (req, res) => res.json(service.getRecipe(idParam(req))));
  api.post('/recipes', (req, res) => res.status(201).json(service.createRecipe(recipeInput.parse(req.body))));
  api.put('/recipes/:id', (req, res) => res.json(service.updateRecipe(idParam(req), recipeInput.parse(req.body))));
  api.delete('/recipes/:id', (req, res) => {
    service.deleteRecipe(idParam(req));
    res.status(204).end();
  });
  api.post('/recipes/preview', (req, res) => {
    const existingId = req.query.id ? Number(req.query.id) : null;
    res.json(service.previewRecipe(recipeInput.parse(req.body), existingId));
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'Ruta no encontrada')));
  app.use('/api', api);

  if (opts.staticDir && fs.existsSync(opts.staticDir)) {
    app.use(express.static(opts.staticDir));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(opts.staticDir!, 'index.html')));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues.map((i) => i.message).join('. ') });
    } else if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'JSON no válido' });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  });

  return app;
}
