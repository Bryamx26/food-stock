import { describe, expect, it } from 'vitest';
import {
  CostEngine,
  CostingError,
  NO_LOSSES,
  dependentRecipeIds,
  ingredientPricePerBase,
  suggestedSalePrice,
  yieldFactor,
  type IngredientData,
  type RecipeData,
} from './costing';
import { fromBase, toBase } from './units';

const patata: IngredientData = {
  id: 1,
  name: 'Patata',
  packQuantity: 10,
  packUnit: 'kg',
  packPrice: 12,
  losses: { ...NO_LOSSES, peeling: 20 },
};
const nata: IngredientData = { id: 2, name: 'Nata', packQuantity: 1, packUnit: 'l', packPrice: 4, losses: NO_LOSSES };
const cebolla: IngredientData = {
  id: 3,
  name: 'Cebolla',
  packQuantity: 1,
  packUnit: 'kg',
  packPrice: 2,
  losses: { ...NO_LOSSES, cleaning: 10 },
};
const huevo: IngredientData = { id: 4, name: 'Huevo', packQuantity: 30, packUnit: 'ud', packPrice: 7.5, losses: NO_LOSSES };

function recipe(partial: Partial<RecipeData> & Pick<RecipeData, 'id' | 'name' | 'lines'>): RecipeData {
  return { yieldQuantity: 1, yieldUnit: 'ud', portions: 1, salePrice: null, vatRate: 12, ...partial };
}

describe('unidades', () => {
  it('convierte a unidad base y de vuelta', () => {
    expect(toBase(1.5, 'kg')).toBe(1500);
    expect(toBase(0.75, 'l')).toBe(750);
    expect(fromBase(250, 'kg')).toBe(0.25);
  });
});

describe('precios y mermas', () => {
  it('precio por unidad base a partir del formato de compra', () => {
    expect(ingredientPricePerBase(patata)).toBeCloseTo(0.0012, 10); // 12 € / 10 000 g
    expect(ingredientPricePerBase(huevo)).toBeCloseTo(0.25, 10);
  });

  it('las mermas son sucesivas, no se suman', () => {
    // 10 % limpieza y 20 % cocción -> 0,9 x 0,8 = 0,72 (no 0,70)
    expect(yieldFactor({ cleaning: 10, peeling: 0, cooking: 20, preparation: 0 })).toBeCloseTo(0.72, 12);
  });

  it('rechaza mermas fuera de rango y formatos vacíos', () => {
    const engine = new CostEngine(
      [{ ...patata, losses: { ...NO_LOSSES, cleaning: 100 } }],
      [recipe({ id: 1, name: 'X', lines: [{ kind: 'ingredient', refId: 1, quantity: 1, unit: 'kg', basis: 'bruto', lossOverride: null }] })],
    );
    expect(() => engine.costRecipe(1)).toThrow(CostingError);
    expect(() => ingredientPricePerBase({ packQuantity: 0, packUnit: 'kg', packPrice: 3 })).toThrow(CostingError);
  });
});

describe('escandallo', () => {
  it('cantidad en peso bruto: neto = bruto x aprovechamiento, coste sobre bruto', () => {
    const engine = new CostEngine(
      [patata],
      [recipe({ id: 1, name: 'Puré', lines: [{ kind: 'ingredient', refId: 1, quantity: 500, unit: 'g', basis: 'bruto', lossOverride: null }] })],
    );
    const r = engine.costRecipe(1);
    const line = r.lines[0]!;
    expect(line.grossBase).toBeCloseTo(500);
    expect(line.netBase).toBeCloseTo(400);
    expect(line.cost).toBeCloseTo(0.6, 10);
    expect(line.realPricePerNetBase * 1000).toBeCloseTo(1.5, 10); // 1,20 €/kg / 0,8 = 1,50 €/kg neto
  });

  it('cantidad en peso neto: bruto = neto / aprovechamiento', () => {
    const engine = new CostEngine(
      [patata],
      [recipe({ id: 1, name: 'Puré', lines: [{ kind: 'ingredient', refId: 1, quantity: 0.5, unit: 'kg', basis: 'neto', lossOverride: null }] })],
    );
    const line = engine.costRecipe(1).lines[0]!;
    expect(line.grossBase).toBeCloseTo(625);
    expect(line.cost).toBeCloseTo(0.75, 10);
  });

  it('las mermas de la línea sustituyen a las del ingrediente', () => {
    const engine = new CostEngine(
      [patata],
      [
        recipe({
          id: 1,
          name: 'Patata asada',
          lines: [
            {
              kind: 'ingredient',
              refId: 1,
              quantity: 1,
              unit: 'kg',
              basis: 'neto',
              lossOverride: { cleaning: 0, peeling: 0, cooking: 25, preparation: 0 },
            },
          ],
        }),
      ],
    );
    expect(engine.costRecipe(1).lines[0]!.cost).toBeCloseTo(1.6, 10); // 1000/0,75 g x 0,0012
  });

  it('subrecetas, coste por ración, food cost y margen', () => {
    const salsa = recipe({
      id: 10,
      name: 'Salsa de cebolla',
      yieldQuantity: 1,
      yieldUnit: 'l',
      lines: [
        { kind: 'ingredient', refId: 2, quantity: 1, unit: 'l', basis: 'bruto', lossOverride: null }, // 4,00
        { kind: 'ingredient', refId: 3, quantity: 200, unit: 'g', basis: 'bruto', lossOverride: null }, // 0,40
      ],
    });
    const plato = recipe({
      id: 20,
      name: 'Huevos con salsa',
      portions: 2,
      salePrice: 22.4,
      vatRate: 12,
      lines: [
        { kind: 'recipe', refId: 10, quantity: 100, unit: 'ml', basis: 'bruto', lossOverride: null }, // 0,44
        { kind: 'ingredient', refId: 4, quantity: 4, unit: 'ud', basis: 'bruto', lossOverride: null }, // 1,00
      ],
    });
    const engine = new CostEngine([nata, cebolla, huevo], [salsa, plato]);

    const s = engine.costRecipe(10);
    expect(s.totalCost).toBeCloseTo(4.4, 10);
    expect(s.costPerYieldBase).toBeCloseTo(0.0044, 12);

    const p = engine.costRecipe(20);
    expect(p.totalCost).toBeCloseTo(1.44, 10);
    expect(p.costPerPortion).toBeCloseTo(0.72, 10);
    expect(p.salePriceNet).toBeCloseTo(20, 10); // 22,40 / 1,12
    expect(p.foodCostPct).toBeCloseTo(3.6, 10);
    expect(p.grossMargin).toBeCloseTo(19.28, 10);
    expect(p.grossMarginPct).toBeCloseTo(96.4, 10);
    expect(p.lines.reduce((a, l) => a + l.shareOfTotal, 0)).toBeCloseTo(100, 10);
  });

  it('sin PVP no hay food cost ni margen', () => {
    const engine = new CostEngine([huevo], [recipe({ id: 1, name: 'X', lines: [{ kind: 'ingredient', refId: 4, quantity: 2, unit: 'ud', basis: 'bruto', lossOverride: null }] })]);
    const r = engine.costRecipe(1);
    expect(r.foodCostPct).toBeNull();
    expect(r.grossMargin).toBeNull();
  });

  it('PVP recomendado para un food cost objetivo', () => {
    // coste 3 €, objetivo 30 %, IVA 12 % -> 10 € sin IVA -> 11,20 € con IVA
    expect(suggestedSalePrice(3, 30, 12)).toBeCloseTo(11.2, 10);
  });

  it('detecta unidades incompatibles', () => {
    const engine = new CostEngine([huevo], [recipe({ id: 1, name: 'X', lines: [{ kind: 'ingredient', refId: 4, quantity: 100, unit: 'g', basis: 'bruto', lossOverride: null }] })]);
    expect(() => engine.costRecipe(1)).toThrow(/n'est pas compatible/);
  });

  it('detecta referencias circulares', () => {
    const a = recipe({ id: 1, name: 'A', lines: [{ kind: 'recipe', refId: 2, quantity: 1, unit: 'ud', basis: 'bruto', lossOverride: null }] });
    const b = recipe({ id: 2, name: 'B', lines: [{ kind: 'recipe', refId: 1, quantity: 1, unit: 'ud', basis: 'bruto', lossOverride: null }] });
    expect(() => new CostEngine([], [a, b]).costRecipe(1)).toThrow(/circulaire/);
  });

  it('encuentra las recetas afectadas por un ingrediente (también indirectamente)', () => {
    const salsa = recipe({ id: 10, name: 'Salsa', lines: [{ kind: 'ingredient', refId: 3, quantity: 1, unit: 'kg', basis: 'bruto', lossOverride: null }] });
    const plato = recipe({ id: 20, name: 'Plato', lines: [{ kind: 'recipe', refId: 10, quantity: 1, unit: 'ud', basis: 'bruto', lossOverride: null }] });
    const otro = recipe({ id: 30, name: 'Otro', lines: [{ kind: 'ingredient', refId: 4, quantity: 1, unit: 'ud', basis: 'bruto', lossOverride: null }] });
    expect([...dependentRecipeIds([salsa, plato, otro], { kind: 'ingredient', id: 3 })].sort()).toEqual([10, 20]);
  });
});
