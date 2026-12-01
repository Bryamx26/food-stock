import type { LineBasis, Losses, RecipeCost } from '../../src/domain/costing';
import type { Dimension, Unit } from '../../src/domain/units';

export type { LineBasis, Losses, RecipeCost, Unit, Dimension };

export interface Settings {
  currency: string;
  locale: string;
  defaultVatRate: number;
  targetFoodCostPct: number;
}

export interface Ingredient {
  id: number;
  name: string;
  category: string;
  notes: string;
  packQuantity: number;
  packUnit: Unit;
  packPrice: number;
  losses: Losses;
  dimension: Dimension;
  pricePerBase: number;
  yieldFactor: number;
  realPricePerNetBase: number;
  usedInCount: number;
}

export interface PricePoint {
  packQuantity: number;
  packUnit: Unit;
  packPrice: number;
  pricePerBase: number;
  validFrom: string;
}

export interface IngredientDetail extends Ingredient {
  usedIn: { id: number; name: string }[];
  priceHistory: PricePoint[];
}

export interface IngredientInput {
  name: string;
  category: string;
  notes: string;
  packQuantity: number;
  packUnit: Unit;
  packPrice: number;
  losses: Losses;
}

export type RecipeKind = 'plato' | 'elaboracion';

export interface RecipeSummary {
  id: number;
  name: string;
  kind: RecipeKind;
  category: string;
  portions: number;
  yieldQuantity: number;
  yieldUnit: Unit;
  salePrice: number | null;
  vatRate: number;
  totalCost: number | null;
  costPerPortion: number | null;
  costPerYieldBase: number | null;
  foodCostPct: number | null;
  grossMargin: number | null;
  lineCount: number | null;
  error: string | null;
}

export interface RecipeLineInput {
  kind: 'ingredient' | 'recipe';
  refId: number;
  quantity: number;
  unit: Unit;
  basis: LineBasis;
  lossOverride: Losses | null;
}

export interface RecipeInput {
  name: string;
  kind: RecipeKind;
  category: string;
  yieldQuantity: number;
  yieldUnit: Unit;
  portions: number;
  salePrice: number | null;
  vatRate: number;
  notes: string;
  lines: RecipeLineInput[];
}

export interface CostSnapshot {
  totalCost: number;
  costPerPortion: number;
  salePrice: number | null;
  foodCostPct: number | null;
  reason: string;
  createdAt: string;
}

export interface RecipeDetail extends RecipeInput {
  id: number;
  cost: RecipeCost | null;
  error: string | null;
  usedIn: { id: number; name: string }[];
  history: CostSnapshot[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${url}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `Error ${res.status}`);
  return data as T;
}

export const api = {
  settings: () => request<Settings>('GET', '/settings'),
  saveSettings: (s: Settings) => request<Settings>('PUT', '/settings', s),

  ingredients: () => request<Ingredient[]>('GET', '/ingredients'),
  ingredient: (id: number) => request<IngredientDetail>('GET', `/ingredients/${id}`),
  createIngredient: (i: IngredientInput) => request<IngredientDetail>('POST', '/ingredients', i),
  updateIngredient: (id: number, i: IngredientInput) => request<IngredientDetail>('PUT', `/ingredients/${id}`, i),
  deleteIngredient: (id: number) => request<void>('DELETE', `/ingredients/${id}`),

  recipes: () => request<RecipeSummary[]>('GET', '/recipes'),
  recipe: (id: number) => request<RecipeDetail>('GET', `/recipes/${id}`),
  createRecipe: (r: RecipeInput) => request<RecipeDetail>('POST', '/recipes', r),
  updateRecipe: (id: number, r: RecipeInput) => request<RecipeDetail>('PUT', `/recipes/${id}`, r),
  deleteRecipe: (id: number) => request<void>('DELETE', `/recipes/${id}`),
  previewRecipe: (r: RecipeInput, id: number | null) =>
    request<RecipeCost>('POST', `/recipes/preview${id ? `?id=${id}` : ''}`, r),
};
