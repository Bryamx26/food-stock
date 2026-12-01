import { z } from 'zod';
import { UNITS } from '../domain/units';

const unit = z.enum(UNITS);
const pct = z.number().finite().min(0).max(99.99);
const losses = z.object({ cleaning: pct, peeling: pct, cooking: pct, preparation: pct });

export const ingredientInput = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(120),
  category: z.string().trim().max(60).default(''),
  packQuantity: z.number().finite().positive('La cantidad del formato debe ser mayor que 0'),
  packUnit: unit,
  packPrice: z.number().finite().min(0, 'El precio no puede ser negativo'),
  losses,
  notes: z.string().max(2000).default(''),
});
export type IngredientInput = z.infer<typeof ingredientInput>;

export const recipeLineInput = z.object({
  kind: z.enum(['ingredient', 'recipe']),
  refId: z.number().int().positive(),
  quantity: z.number().finite().positive('La cantidad debe ser mayor que 0'),
  unit,
  basis: z.enum(['bruto', 'neto']),
  lossOverride: losses.nullable().default(null),
});

export const recipeInput = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(120),
  kind: z.enum(['plato', 'elaboracion']),
  category: z.string().trim().max(60).default(''),
  yieldQuantity: z.number().finite().positive('La cantidad producida debe ser mayor que 0'),
  yieldUnit: unit,
  portions: z.number().finite().positive('Las raciones deben ser mayores que 0'),
  salePrice: z.number().finite().min(0).nullable(),
  vatRate: z.number().finite().min(0).max(100),
  notes: z.string().max(5000).default(''),
  lines: z.array(recipeLineInput).max(300),
});
export type RecipeInput = z.infer<typeof recipeInput>;

export const settingsInput = z.object({
  currency: z.string().trim().regex(/^[A-Z]{3}$/, 'Código de moneda ISO 4217 (p. ej. EUR)'),
  locale: z.string().trim().min(2).max(20),
  defaultVatRate: z.number().finite().min(0).max(100),
  targetFoodCostPct: z.number().finite().min(1).max(100),
});
export type Settings = z.infer<typeof settingsInput>;
