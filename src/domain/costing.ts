/**
 * Motor de cálculo de escandallos (food cost).
 *
 * Es código puro: no conoce la base de datos ni la interfaz. El servidor le pasa
 * ingredientes y recetas y obtiene el desglose de costes. Así la misma lógica
 * sirve para la API, para los tests y, en el futuro, para inventario, pedidos y
 * análisis de ventas (consumo teórico = cantidades de este mismo cálculo).
 *
 * Definiciones (todas las cantidades internas en unidad base: g, ml o ud):
 *
 *   precio por unidad base     = precio del formato / cantidad del formato en base
 *   aprovechamiento (rend.)    = (1 - limpieza) x (1 - pelado) x (1 - cocción) x (1 - preparación)
 *                                (las mermas son sucesivas: cada una se aplica sobre lo que queda)
 *   peso neto                  = peso bruto x aprovechamiento
 *   peso bruto                 = peso neto / aprovechamiento
 *   coste de la línea          = peso bruto x precio por unidad base
 *                                (se paga lo que se compra, no lo que se aprovecha)
 *   coste real por unidad neta = precio por unidad base / aprovechamiento
 *   coste total receta         = suma de costes de las líneas
 *   coste por ración           = coste total / raciones
 *   PVP sin IVA                = PVP / (1 + IVA)
 *   food cost %                = coste por ración / PVP sin IVA x 100
 *   margen bruto por ración    = PVP sin IVA - coste por ración
 *   margen bruto %             = margen bruto / PVP sin IVA x 100
 *   PVP recomendado            = coste por ración / food cost objetivo x (1 + IVA)
 */

import { type Unit, sameDimension, toBase } from './units';

export const LOSS_KEYS = ['cleaning', 'peeling', 'cooking', 'preparation'] as const;
export type LossKey = (typeof LOSS_KEYS)[number];

/** Porcentajes de merma (0 a <100) por cada fase. */
export type Losses = Record<LossKey, number>;

export const NO_LOSSES: Losses = { cleaning: 0, peeling: 0, cooking: 0, preparation: 0 };

export interface IngredientData {
  id: number;
  name: string;
  /** Cantidad del formato de compra, p. ej. 5 (kg) en un saco de 5 kg. */
  packQuantity: number;
  packUnit: Unit;
  /** Precio pagado por el formato completo, sin IVA. */
  packPrice: number;
  /** Mermas por defecto del ingrediente. */
  losses: Losses;
}

export type LineBasis = 'bruto' | 'neto';

export interface RecipeLineData {
  kind: 'ingredient' | 'recipe';
  refId: number;
  quantity: number;
  unit: Unit;
  /** Si la cantidad introducida es peso bruto (compra) o neto (aprovechable). */
  basis: LineBasis;
  /** Mermas específicas para esta línea. null = usar las del ingrediente (o 0 en subrecetas). */
  lossOverride: Losses | null;
}

export interface RecipeData {
  id: number;
  name: string;
  /** Cantidad que produce la receta (necesaria para usarla como subreceta). */
  yieldQuantity: number;
  yieldUnit: Unit;
  portions: number;
  /** PVP con IVA incluido; null si no se vende (elaboración intermedia). */
  salePrice: number | null;
  /** IVA en porcentaje, p. ej. 12. */
  vatRate: number;
  lines: RecipeLineData[];
}

export interface LineCost {
  kind: 'ingredient' | 'recipe';
  refId: number;
  name: string;
  quantity: number;
  unit: Unit;
  basis: LineBasis;
  losses: Losses;
  /** Aprovechamiento como fracción (0-1]. */
  yieldFactor: number;
  grossBase: number;
  netBase: number;
  /** Precio por unidad base bruta (€/g, €/ml, €/ud). */
  pricePerBase: number;
  /** Coste real por unidad base neta, ya con mermas. */
  realPricePerNetBase: number;
  cost: number;
  /** Participación de la línea en el coste total (0-100). */
  shareOfTotal: number;
}

export interface RecipeCost {
  recipeId: number;
  name: string;
  lines: LineCost[];
  totalCost: number;
  portions: number;
  costPerPortion: number;
  yieldBase: number;
  yieldUnit: Unit;
  /** Coste por unidad base de lo producido (€/g, €/ml, €/ud) — se usa al ser subreceta. */
  costPerYieldBase: number;
  salePrice: number | null;
  vatRate: number;
  salePriceNet: number | null;
  foodCostPct: number | null;
  grossMargin: number | null;
  grossMarginPct: number | null;
}

export class CostingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CostingError';
  }
}

export function validateLosses(losses: Losses, context: string): void {
  for (const key of LOSS_KEYS) {
    const v = losses[key];
    if (!Number.isFinite(v) || v < 0 || v >= 100) {
      throw new CostingError(`${context} : la perte doit être comprise entre 0 et 99,99 %`);
    }
  }
}

/** Aprovechamiento (fracción) a partir de mermas sucesivas en porcentaje. */
export function yieldFactor(losses: Losses): number {
  return LOSS_KEYS.reduce((acc, key) => acc * (1 - losses[key] / 100), 1);
}

/** Precio por unidad base (€/g, €/ml o €/ud) de un ingrediente. */
export function ingredientPricePerBase(ing: Pick<IngredientData, 'packQuantity' | 'packUnit' | 'packPrice'>): number {
  const base = toBase(ing.packQuantity, ing.packUnit);
  if (!(base > 0)) throw new CostingError('La quantité du conditionnement doit être supérieure à 0');
  if (!Number.isFinite(ing.packPrice) || ing.packPrice < 0) throw new CostingError('Le prix ne peut pas être négatif');
  return ing.packPrice / base;
}

export function salePriceNet(salePrice: number, vatRate: number): number {
  return salePrice / (1 + vatRate / 100);
}

/** PVP (IVA incluido) necesario para alcanzar un food cost objetivo. */
export function suggestedSalePrice(costPerPortion: number, targetFoodCostPct: number, vatRate: number): number | null {
  if (!(targetFoodCostPct > 0)) return null;
  return (costPerPortion / (targetFoodCostPct / 100)) * (1 + vatRate / 100);
}

/**
 * Calcula escandallos con soporte de subrecetas (recetas dentro de recetas).
 * Memoriza los resultados y detecta referencias circulares.
 */
export class CostEngine {
  private readonly ingredients: Map<number, IngredientData>;
  private readonly recipes: Map<number, RecipeData>;
  private readonly cache = new Map<number, RecipeCost>();

  constructor(ingredients: Iterable<IngredientData>, recipes: Iterable<RecipeData>) {
    this.ingredients = new Map([...ingredients].map((i) => [i.id, i]));
    this.recipes = new Map([...recipes].map((r) => [r.id, r]));
  }

  costRecipe(recipeId: number): RecipeCost {
    return this.compute(recipeId, []);
  }

  /** Calcula una receta que aún no está guardada (vista previa en el editor). */
  costDraft(draft: RecipeData): RecipeCost {
    return this.computeRecipe(draft, [draft.id]);
  }

  private compute(recipeId: number, stack: number[]): RecipeCost {
    const cached = this.cache.get(recipeId);
    if (cached) return cached;
    const recipe = this.recipes.get(recipeId);
    if (!recipe) throw new CostingError(`La recette #${recipeId} n'existe pas`);
    if (stack.includes(recipeId)) {
      const path = [...stack, recipeId].map((id) => this.recipes.get(id)?.name ?? `#${id}`).join(' → ');
      throw new CostingError(`Référence circulaire entre recettes : ${path}`);
    }
    const result = this.computeRecipe(recipe, [...stack, recipeId]);
    this.cache.set(recipeId, result);
    return result;
  }

  private computeRecipe(recipe: RecipeData, stack: number[]): RecipeCost {
    if (!(recipe.portions > 0)) throw new CostingError(`${recipe.name} : le nombre de portions doit être supérieur à 0`);
    if (!(recipe.yieldQuantity > 0)) throw new CostingError(`${recipe.name} : la quantité produite doit être supérieure à 0`);
    if (!(recipe.vatRate >= 0)) throw new CostingError(`${recipe.name} : TVA invalide`);

    const partial = recipe.lines.map((line, index) => this.computeLine(recipe, line, index, stack));
    const totalCost = partial.reduce((sum, l) => sum + l.cost, 0);
    const lines: LineCost[] = partial.map((l) => ({
      ...l,
      shareOfTotal: totalCost > 0 ? (l.cost / totalCost) * 100 : 0,
    }));

    const costPerPortion = totalCost / recipe.portions;
    const yieldBase = toBase(recipe.yieldQuantity, recipe.yieldUnit);

    let net: number | null = null;
    let foodCostPct: number | null = null;
    let grossMargin: number | null = null;
    let grossMarginPct: number | null = null;
    if (recipe.salePrice !== null && recipe.salePrice > 0) {
      net = salePriceNet(recipe.salePrice, recipe.vatRate);
      foodCostPct = (costPerPortion / net) * 100;
      grossMargin = net - costPerPortion;
      grossMarginPct = (grossMargin / net) * 100;
    }

    return {
      recipeId: recipe.id,
      name: recipe.name,
      lines,
      totalCost,
      portions: recipe.portions,
      costPerPortion,
      yieldBase,
      yieldUnit: recipe.yieldUnit,
      costPerYieldBase: totalCost / yieldBase,
      salePrice: recipe.salePrice,
      vatRate: recipe.vatRate,
      salePriceNet: net,
      foodCostPct,
      grossMargin,
      grossMarginPct,
    };
  }

  private computeLine(
    recipe: RecipeData,
    line: RecipeLineData,
    index: number,
    stack: number[],
  ): Omit<LineCost, 'shareOfTotal'> {
    const ctx = `${recipe.name}, ligne ${index + 1}`;
    if (!(line.quantity > 0)) throw new CostingError(`${ctx} : la quantité doit être supérieure à 0`);

    let name: string;
    let pricePerBase: number;
    let defaultLosses: Losses;
    let refUnit: Unit;

    if (line.kind === 'ingredient') {
      const ing = this.ingredients.get(line.refId);
      if (!ing) throw new CostingError(`${ctx} : l'ingrédient #${line.refId} n'existe pas`);
      name = ing.name;
      pricePerBase = ingredientPricePerBase(ing);
      defaultLosses = ing.losses;
      refUnit = ing.packUnit;
    } else {
      const sub = this.compute(line.refId, stack);
      const subRecipe = this.recipes.get(line.refId)!;
      name = sub.name;
      pricePerBase = sub.costPerYieldBase;
      defaultLosses = NO_LOSSES;
      refUnit = subRecipe.yieldUnit;
    }

    if (!sameDimension(line.unit, refUnit)) {
      throw new CostingError(
        `${ctx} (${name}) : l'unité "${line.unit}" n'est pas compatible avec "${refUnit}"`,
      );
    }

    const losses = line.lossOverride ?? defaultLosses;
    validateLosses(losses, `${ctx} (${name})`);
    const yf = yieldFactor(losses);
    const qtyBase = toBase(line.quantity, line.unit);
    const grossBase = line.basis === 'bruto' ? qtyBase : qtyBase / yf;
    const netBase = line.basis === 'bruto' ? qtyBase * yf : qtyBase;

    return {
      kind: line.kind,
      refId: line.refId,
      name,
      quantity: line.quantity,
      unit: line.unit,
      basis: line.basis,
      losses,
      yieldFactor: yf,
      grossBase,
      netBase,
      pricePerBase,
      realPricePerNetBase: pricePerBase / yf,
      cost: grossBase * pricePerBase,
    };
  }
}

/** Ids de recetas que usan (directa o indirectamente) un ingrediente o una receta. */
export function dependentRecipeIds(
  recipes: Iterable<RecipeData>,
  target: { kind: 'ingredient' | 'recipe'; id: number },
): Set<number> {
  const list = [...recipes];
  const result = new Set<number>();
  const queue: Array<{ kind: 'ingredient' | 'recipe'; id: number }> = [target];
  while (queue.length) {
    const t = queue.shift()!;
    for (const r of list) {
      if (result.has(r.id)) continue;
      if (r.lines.some((l) => l.kind === t.kind && l.refId === t.id)) {
        result.add(r.id);
        queue.push({ kind: 'recipe', id: r.id });
      }
    }
  }
  return result;
}
