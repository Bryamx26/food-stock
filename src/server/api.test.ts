import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { openDatabase } from './db';
import { createApp } from './app';

const noLoss = { cleaning: 0, peeling: 0, cooking: 0, preparation: 0 };
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  app = createApp(openDatabase(':memory:'));
});

async function ingredient(body: Record<string, unknown>) {
  const res = await request(app).post('/api/ingredients').send({ category: '', notes: '', losses: noLoss, ...body });
  expect(res.status).toBe(201);
  return res.body;
}

function recipeBody(over: Record<string, unknown>) {
  return { kind: 'plato', category: '', yieldQuantity: 1, yieldUnit: 'ud', portions: 1, salePrice: null, vatRate: 12, notes: '', lines: [], ...over };
}

describe('API de escandallos', () => {
  it('actualiza los escandallos al cambiar un precio y guarda el historial', async () => {
    const nata = await ingredient({ name: 'Nata', packQuantity: 1, packUnit: 'l', packPrice: 4 });
    const salsa = (
      await request(app)
        .post('/api/recipes')
        .send(recipeBody({ name: 'Salsa', kind: 'elaboracion', yieldQuantity: 500, yieldUnit: 'ml', lines: [{ kind: 'ingredient', refId: nata.id, quantity: 500, unit: 'ml', basis: 'bruto' }] }))
    ).body;
    expect(salsa.cost.totalCost).toBeCloseTo(2);
    const plato = (
      await request(app)
        .post('/api/recipes')
        .send(recipeBody({ name: 'Plato', salePrice: 11.2, lines: [{ kind: 'recipe', refId: salsa.id, quantity: 100, unit: 'ml', basis: 'bruto' }] }))
    ).body;
    expect(plato.cost.totalCost).toBeCloseTo(0.4);
    expect(plato.cost.foodCostPct).toBeCloseTo(4);

    const upd = await request(app).put(`/api/ingredients/${nata.id}`).send({ name: 'Nata', category: '', notes: '', losses: noLoss, packQuantity: 1, packUnit: 'l', packPrice: 5 });
    expect(upd.status).toBe(200);
    expect(upd.body.priceHistory).toHaveLength(2);

    const after = (await request(app).get(`/api/recipes/${plato.id}`)).body;
    expect(after.cost.totalCost).toBeCloseTo(0.5);
    expect(after.history).toHaveLength(2);
    expect(after.history[0].totalCost).toBeCloseTo(0.5);
    expect(after.history[1].totalCost).toBeCloseTo(0.4);
    expect(after.history[0].reason).toMatch(/Prix de Nata/);
  });

  it('rechaza un cambio de unidad que rompe un escandallo y no guarda nada', async () => {
    const huevo = await ingredient({ name: 'Huevo', packQuantity: 30, packUnit: 'ud', packPrice: 7.5 });
    await request(app).post('/api/recipes').send(recipeBody({ name: 'Tortilla', lines: [{ kind: 'ingredient', refId: huevo.id, quantity: 3, unit: 'ud', basis: 'bruto' }] }));
    const res = await request(app).put(`/api/ingredients/${huevo.id}`).send({ name: 'Huevo', category: '', notes: '', losses: noLoss, packQuantity: 2, packUnit: 'kg', packPrice: 7.5 });
    expect(res.status).toBe(422);
    const still = (await request(app).get(`/api/ingredients/${huevo.id}`)).body;
    expect(still.packUnit).toBe('ud');
    expect(still.priceHistory).toHaveLength(1);
  });

  it('impide referencias circulares entre recetas', async () => {
    const a = (await request(app).post('/api/recipes').send(recipeBody({ name: 'A', kind: 'elaboracion' }))).body;
    const b = (await request(app).post('/api/recipes').send(recipeBody({ name: 'B', kind: 'elaboracion', lines: [{ kind: 'recipe', refId: a.id, quantity: 1, unit: 'ud', basis: 'bruto' }] }))).body;
    const res = await request(app).put(`/api/recipes/${a.id}`).send(recipeBody({ name: 'A', kind: 'elaboracion', lines: [{ kind: 'recipe', refId: b.id, quantity: 1, unit: 'ud', basis: 'bruto' }] }));
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/circulaire/);
  });

  it('no permite borrar ingredientes en uso ni nombres duplicados', async () => {
    const sal = await ingredient({ name: 'Sal', packQuantity: 1, packUnit: 'kg', packPrice: 0.5 });
    await request(app).post('/api/recipes').send(recipeBody({ name: 'X', lines: [{ kind: 'ingredient', refId: sal.id, quantity: 5, unit: 'g', basis: 'bruto' }] }));
    expect((await request(app).delete(`/api/ingredients/${sal.id}`)).status).toBe(409);
    expect((await request(app).post('/api/ingredients').send({ name: 'sal', packQuantity: 1, packUnit: 'kg', packPrice: 1, losses: noLoss })).status).toBe(409);
  });

  it('valida la entrada', async () => {
    const res = await request(app).post('/api/ingredients').send({ name: '', packQuantity: 0, packUnit: 'kg', packPrice: 1, losses: noLoss });
    expect(res.status).toBe(400);
  });

  it('vista previa sin guardar', async () => {
    const harina = await ingredient({ name: 'Harina', packQuantity: 25, packUnit: 'kg', packPrice: 20 });
    const res = await request(app).post('/api/recipes/preview').send(recipeBody({ name: 'Masa', portions: 4, salePrice: 8.96, lines: [{ kind: 'ingredient', refId: harina.id, quantity: 1, unit: 'kg', basis: 'bruto' }] }));
    expect(res.status).toBe(200);
    expect(res.body.costPerPortion).toBeCloseTo(0.2);
    expect(res.body.foodCostPct).toBeCloseTo(2.5);
    expect((await request(app).get('/api/recipes')).body).toHaveLength(0);
  });
});
