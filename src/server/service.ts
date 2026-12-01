import {
  CostEngine,
  CostingError,
  LOSS_KEYS,
  dependentRecipeIds,
  ingredientPricePerBase,
  yieldFactor,
  type IngredientData,
  type Losses,
  type RecipeCost,
  type RecipeData,
  type RecipeLineData,
} from '../domain/costing';
import { dimensionOf, type Unit } from '../domain/units';
import type { DB } from './db';
import type { IngredientInput, RecipeInput, Settings } from './schemas';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface IngredientRow {
  id: number;
  name: string;
  category: string;
  pack_quantity: number;
  pack_unit: Unit;
  pack_price: number;
  loss_cleaning: number;
  loss_peeling: number;
  loss_cooking: number;
  loss_preparation: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface RecipeRow {
  id: number;
  name: string;
  kind: 'plato' | 'elaboracion';
  category: string;
  yield_quantity: number;
  yield_unit: Unit;
  portions: number;
  sale_price: number | null;
  vat_rate: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

interface LineRow {
  recipe_id: number;
  ingredient_id: number | null;
  sub_recipe_id: number | null;
  quantity: number;
  unit: Unit;
  basis: 'bruto' | 'neto';
  loss_cleaning: number | null;
  loss_peeling: number | null;
  loss_cooking: number | null;
  loss_preparation: number | null;
}

const COST_EPSILON = 1e-6;

function rowToIngredient(r: IngredientRow): IngredientData {
  return {
    id: r.id,
    name: r.name,
    packQuantity: r.pack_quantity,
    packUnit: r.pack_unit,
    packPrice: r.pack_price,
    losses: {
      cleaning: r.loss_cleaning,
      peeling: r.loss_peeling,
      cooking: r.loss_cooking,
      preparation: r.loss_preparation,
    },
  };
}

function rowToLine(r: LineRow): RecipeLineData {
  const hasOverride = r.loss_cleaning !== null;
  return {
    kind: r.ingredient_id !== null ? 'ingredient' : 'recipe',
    refId: (r.ingredient_id ?? r.sub_recipe_id)!,
    quantity: r.quantity,
    unit: r.unit,
    basis: r.basis,
    lossOverride: hasOverride
      ? {
          cleaning: r.loss_cleaning ?? 0,
          peeling: r.loss_peeling ?? 0,
          cooking: r.loss_cooking ?? 0,
          preparation: r.loss_preparation ?? 0,
        }
      : null,
  };
}

export class FoodCostService {
  constructor(private readonly db: DB) {}

  // ---------------------------------------------------------------- ajustes

  getSettings(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      currency: map.currency ?? 'EUR',
      locale: map.locale ?? 'es-ES',
      defaultVatRate: Number(map.defaultVatRate ?? 12),
      targetFoodCostPct: Number(map.targetFoodCostPct ?? 30),
    };
  }

  updateSettings(s: Settings): Settings {
    const stmt = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    this.db.transaction(() => {
      for (const [k, v] of Object.entries(s)) stmt.run(k, String(v));
    })();
    return this.getSettings();
  }

  // ------------------------------------------------------------ carga datos

  private allIngredientRows(): IngredientRow[] {
    return this.db.prepare('SELECT * FROM ingredients ORDER BY name').all() as IngredientRow[];
  }

  private allRecipeRows(): RecipeRow[] {
    return this.db.prepare('SELECT * FROM recipes ORDER BY name').all() as RecipeRow[];
  }

  private allRecipeData(): RecipeData[] {
    const lines = this.db.prepare('SELECT * FROM recipe_lines ORDER BY recipe_id, position').all() as LineRow[];
    const byRecipe = new Map<number, RecipeLineData[]>();
    for (const l of lines) {
      const list = byRecipe.get(l.recipe_id) ?? [];
      list.push(rowToLine(l));
      byRecipe.set(l.recipe_id, list);
    }
    return this.allRecipeRows().map((r) => ({
      id: r.id,
      name: r.name,
      yieldQuantity: r.yield_quantity,
      yieldUnit: r.yield_unit,
      portions: r.portions,
      salePrice: r.sale_price,
      vatRate: r.vat_rate,
      lines: byRecipe.get(r.id) ?? [],
    }));
  }

  private engine(): CostEngine {
    return new CostEngine(this.allIngredientRows().map(rowToIngredient), this.allRecipeData());
  }

  // ----------------------------------------------------------- ingredientes

  listIngredients() {
    const usage = new Map(
      (
        this.db
          .prepare('SELECT ingredient_id AS id, COUNT(DISTINCT recipe_id) AS n FROM recipe_lines WHERE ingredient_id IS NOT NULL GROUP BY ingredient_id')
          .all() as { id: number; n: number }[]
      ).map((r) => [r.id, r.n]),
    );
    return this.allIngredientRows().map((r) => this.presentIngredient(r, usage.get(r.id) ?? 0));
  }

  getIngredient(id: number) {
    const row = this.db.prepare('SELECT * FROM ingredients WHERE id = ?').get(id) as IngredientRow | undefined;
    if (!row) throw new HttpError(404, 'Ingrédient introuvable');
    const recipes = this.db
      .prepare(
        `SELECT DISTINCT r.id, r.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id
         WHERE l.ingredient_id = ? ORDER BY r.name`,
      )
      .all(id) as { id: number; name: string }[];
    const priceHistory = this.db
      .prepare('SELECT pack_quantity AS packQuantity, pack_unit AS packUnit, pack_price AS packPrice, price_per_base AS pricePerBase, valid_from AS validFrom FROM ingredient_price_history WHERE ingredient_id = ? ORDER BY valid_from DESC, id DESC')
      .all(id);
    return { ...this.presentIngredient(row, recipes.length), usedIn: recipes, priceHistory };
  }

  private presentIngredient(r: IngredientRow, usedInCount: number) {
    const data = rowToIngredient(r);
    const pricePerBase = ingredientPricePerBase(data);
    const yf = yieldFactor(data.losses);
    return {
      ...data,
      category: r.category,
      notes: r.notes,
      dimension: dimensionOf(r.pack_unit),
      pricePerBase,
      yieldFactor: yf,
      realPricePerNetBase: pricePerBase / yf,
      usedInCount,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  createIngredient(input: IngredientInput) {
    const id = this.tx(() => {
      this.assertUniqueName('ingredients', input.name);
      const res = this.db
        .prepare(
          `INSERT INTO ingredients (name, category, pack_quantity, pack_unit, pack_price,
             loss_cleaning, loss_peeling, loss_cooking, loss_preparation, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(input.name, input.category, input.packQuantity, input.packUnit, input.packPrice, ...lossArgs(input.losses), input.notes);
      const newId = Number(res.lastInsertRowid);
      this.recordPrice(newId, input);
      return newId;
    });
    return this.getIngredient(id);
  }

  updateIngredient(id: number, input: IngredientInput) {
    this.tx(() => {
      const before = this.db.prepare('SELECT * FROM ingredients WHERE id = ?').get(id) as IngredientRow | undefined;
      if (!before) throw new HttpError(404, 'Ingrédient introuvable');
      this.assertUniqueName('ingredients', input.name, id);
      this.db
        .prepare(
          `UPDATE ingredients SET name = ?, category = ?, pack_quantity = ?, pack_unit = ?, pack_price = ?,
             loss_cleaning = ?, loss_peeling = ?, loss_cooking = ?, loss_preparation = ?, notes = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(input.name, input.category, input.packQuantity, input.packUnit, input.packPrice, ...lossArgs(input.losses), input.notes, id);

      const priceChanged =
        before.pack_price !== input.packPrice ||
        before.pack_quantity !== input.packQuantity ||
        before.pack_unit !== input.packUnit;
      if (priceChanged) this.recordPrice(id, input);

      const affected = dependentRecipeIds(this.allRecipeData(), { kind: 'ingredient', id });
      if (affected.size) {
        const reason = priceChanged ? `Prix de ${input.name} mis à jour` : `Ingrédient ${input.name} modifié`;
        this.refreshSnapshots(reason, affected);
      }
    });
    return this.getIngredient(id);
  }

  deleteIngredient(id: number) {
    this.tx(() => {
      const used = this.db
        .prepare('SELECT DISTINCT r.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE l.ingredient_id = ?')
        .all(id) as { name: string }[];
      if (used.length) {
        throw new HttpError(409, `No se puede eliminar: se usa en ${used.map((u) => u.name).join(', ')}`);
      }
      const res = this.db.prepare('DELETE FROM ingredients WHERE id = ?').run(id);
      if (res.changes === 0) throw new HttpError(404, 'Ingrédient introuvable');
    });
  }

  private recordPrice(id: number, input: Pick<IngredientInput, 'packQuantity' | 'packUnit' | 'packPrice'>) {
    this.db
      .prepare('INSERT INTO ingredient_price_history (ingredient_id, pack_quantity, pack_unit, pack_price, price_per_base) VALUES (?, ?, ?, ?, ?)')
      .run(id, input.packQuantity, input.packUnit, input.packPrice, ingredientPricePerBase(input));
  }

  // ---------------------------------------------------------------- recetas

  listRecipes() {
    const engine = this.engine();
    return this.allRecipeRows().map((r) => {
      let cost: RecipeCost | null = null;
      let error: string | null = null;
      try {
        cost = engine.costRecipe(r.id);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      return {
        id: r.id,
        name: r.name,
        kind: r.kind,
        category: r.category,
        portions: r.portions,
        yieldQuantity: r.yield_quantity,
        yieldUnit: r.yield_unit,
        salePrice: r.sale_price,
        vatRate: r.vat_rate,
        updatedAt: r.updated_at,
        totalCost: cost?.totalCost ?? null,
        costPerPortion: cost?.costPerPortion ?? null,
        costPerYieldBase: cost?.costPerYieldBase ?? null,
        foodCostPct: cost?.foodCostPct ?? null,
        grossMargin: cost?.grossMargin ?? null,
        lineCount: cost?.lines.length ?? null,
        error,
      };
    });
  }

  getRecipe(id: number) {
    const row = this.db.prepare('SELECT * FROM recipes WHERE id = ?').get(id) as RecipeRow | undefined;
    if (!row) throw new HttpError(404, 'Recette introuvable');
    const data = this.allRecipeData().find((r) => r.id === id)!;
    let cost: RecipeCost | null = null;
    let error: string | null = null;
    try {
      cost = this.engine().costRecipe(id);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const usedIn = this.db
      .prepare(
        `SELECT DISTINCT r.id, r.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id
         WHERE l.sub_recipe_id = ? ORDER BY r.name`,
      )
      .all(id) as { id: number; name: string }[];
    const history = this.db
      .prepare(
        `SELECT total_cost AS totalCost, cost_per_portion AS costPerPortion, sale_price AS salePrice,
                food_cost_pct AS foodCostPct, reason, created_at AS createdAt
         FROM recipe_cost_snapshots WHERE recipe_id = ? ORDER BY created_at DESC, id DESC LIMIT 200`,
      )
      .all(id);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      category: row.category,
      yieldQuantity: row.yield_quantity,
      yieldUnit: row.yield_unit,
      portions: row.portions,
      salePrice: row.sale_price,
      vatRate: row.vat_rate,
      notes: row.notes,
      lines: data.lines,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      cost,
      error,
      usedIn,
      history,
    };
  }

  /** Calcula un escandallo sin guardarlo (para el editor en vivo). */
  previewRecipe(input: RecipeInput, existingId: number | null): RecipeCost {
    const recipes = this.allRecipeData().filter((r) => r.id !== existingId);
    const draft: RecipeData = { ...toRecipeData(input), id: existingId ?? 0 };
    // La receta en edición se incluye para detectar ciclos a través de subrecetas.
    const engine = new CostEngine(this.allIngredientRows().map(rowToIngredient), [...recipes, draft]);
    try {
      return engine.costDraft(draft);
    } catch (e) {
      if (e instanceof CostingError) throw new HttpError(422, e.message);
      throw e;
    }
  }

  createRecipe(input: RecipeInput) {
    const id = this.tx(() => {
      this.assertUniqueName('recipes', input.name);
      const res = this.db
        .prepare(
          `INSERT INTO recipes (name, kind, category, yield_quantity, yield_unit, portions, sale_price, vat_rate, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(input.name, input.kind, input.category, input.yieldQuantity, input.yieldUnit, input.portions, input.salePrice, input.vatRate, input.notes);
      const newId = Number(res.lastInsertRowid);
      this.writeLines(newId, input);
      this.refreshSnapshots('Recette créée', new Set([newId]));
      return newId;
    });
    return this.getRecipe(id);
  }

  updateRecipe(id: number, input: RecipeInput) {
    this.tx(() => {
      const exists = this.db.prepare('SELECT 1 FROM recipes WHERE id = ?').get(id);
      if (!exists) throw new HttpError(404, 'Recette introuvable');
      this.assertUniqueName('recipes', input.name, id);
      this.db
        .prepare(
          `UPDATE recipes SET name = ?, kind = ?, category = ?, yield_quantity = ?, yield_unit = ?, portions = ?,
             sale_price = ?, vat_rate = ?, notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
        )
        .run(input.name, input.kind, input.category, input.yieldQuantity, input.yieldUnit, input.portions, input.salePrice, input.vatRate, input.notes, id);
      this.db.prepare('DELETE FROM recipe_lines WHERE recipe_id = ?').run(id);
      this.writeLines(id, input);
      const affected = dependentRecipeIds(this.allRecipeData(), { kind: 'recipe', id });
      affected.add(id);
      this.refreshSnapshots(`Receta ${input.name} modificada`, affected);
    });
    return this.getRecipe(id);
  }

  deleteRecipe(id: number) {
    this.tx(() => {
      const used = this.db
        .prepare('SELECT DISTINCT r.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE l.sub_recipe_id = ?')
        .all(id) as { name: string }[];
      if (used.length) {
        throw new HttpError(409, `No se puede eliminar: se usa como subreceta en ${used.map((u) => u.name).join(', ')}`);
      }
      const res = this.db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
      if (res.changes === 0) throw new HttpError(404, 'Recette introuvable');
    });
  }

  private writeLines(recipeId: number, input: RecipeInput) {
    const stmt = this.db.prepare(
      `INSERT INTO recipe_lines (recipe_id, position, ingredient_id, sub_recipe_id, quantity, unit, basis,
         loss_cleaning, loss_peeling, loss_cooking, loss_preparation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    input.lines.forEach((l, i) => {
      if (l.kind === 'recipe' && l.refId === recipeId) {
        throw new HttpError(422, 'Une recette ne peut pas se contenir elle-même');
      }
      const table = l.kind === 'ingredient' ? 'ingredients' : 'recipes';
      if (!this.db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(l.refId)) {
        throw new HttpError(422, `Ligne ${i + 1} : ${l.kind === 'ingredient' ? 'ingrédient' : 'sous-recette'} inexistant${l.kind === 'ingredient' ? '' : 'e'}`);
      }
      const o = l.lossOverride;
      stmt.run(
        recipeId,
        i,
        l.kind === 'ingredient' ? l.refId : null,
        l.kind === 'recipe' ? l.refId : null,
        l.quantity,
        l.unit,
        l.basis,
        o?.cleaning ?? null,
        o?.peeling ?? null,
        o?.cooking ?? null,
        o?.preparation ?? null,
      );
    });
  }

  // ------------------------------------------------------ historial de coste

  /**
   * Recalcula las recetas indicadas y guarda una foto del coste si ha cambiado.
   * Se ejecuta dentro de la transacción de la modificación: si algún escandallo
   * deja de ser calculable (unidad incompatible, ciclo...), se deshace todo.
   */
  private refreshSnapshots(reason: string, recipeIds: Set<number>) {
    const engine = this.engine();
    const last = this.db.prepare(
      'SELECT total_cost, sale_price FROM recipe_cost_snapshots WHERE recipe_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
    );
    const insert = this.db.prepare(
      `INSERT INTO recipe_cost_snapshots (recipe_id, total_cost, cost_per_portion, sale_price, food_cost_pct, reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const id of recipeIds) {
      let cost: RecipeCost;
      try {
        cost = engine.costRecipe(id);
      } catch (e) {
        if (e instanceof CostingError) throw new HttpError(422, e.message);
        throw e;
      }
      const prev = last.get(id) as { total_cost: number; sale_price: number | null } | undefined;
      const changed =
        !prev ||
        Math.abs(prev.total_cost - cost.totalCost) > COST_EPSILON ||
        prev.sale_price !== cost.salePrice;
      if (changed) {
        insert.run(id, cost.totalCost, cost.costPerPortion, cost.salePrice, cost.foodCostPct, reason);
      }
    }
  }

  // --------------------------------------------------------------- utilidades

  private tx<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  private assertUniqueName(table: 'ingredients' | 'recipes', name: string, exceptId?: number) {
    const row = this.db.prepare(`SELECT id FROM ${table} WHERE name = ? COLLATE NOCASE`).get(name) as { id: number } | undefined;
    if (row && row.id !== exceptId) {
      throw new HttpError(409, `${table === 'ingredients' ? 'Un ingrédient' : 'Une recette'} nommé${table === 'ingredients' ? '' : 'e'} "${name}" existe déjà`);
    }
  }
}

function lossArgs(l: Losses): number[] {
  return LOSS_KEYS.map((k) => l[k]);
}

function toRecipeData(input: RecipeInput): Omit<RecipeData, 'id'> {
  return {
    name: input.name,
    yieldQuantity: input.yieldQuantity,
    yieldUnit: input.yieldUnit,
    portions: input.portions,
    salePrice: input.salePrice,
    vatRate: input.vatRate,
    lines: input.lines,
  };
}
