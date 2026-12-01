/**
 * Unidades de medida.
 *
 * Todos los cálculos internos se hacen en la UNIDAD BASE de cada dimensión:
 *   masa    -> gramo (g)
 *   volumen -> mililitro (ml)
 *   unidad  -> unidad (ud)
 * Así nunca se mezclan escalas (kg con g, l con ml) dentro de una operación.
 */

export const UNITS = ['g', 'kg', 'ml', 'l', 'ud'] as const;
export type Unit = (typeof UNITS)[number];

export type Dimension = 'masa' | 'volumen' | 'unidad';

const UNIT_INFO: Record<Unit, { dimension: Dimension; factor: number }> = {
  g: { dimension: 'masa', factor: 1 },
  kg: { dimension: 'masa', factor: 1000 },
  ml: { dimension: 'volumen', factor: 1 },
  l: { dimension: 'volumen', factor: 1000 },
  ud: { dimension: 'unidad', factor: 1 },
};

export const BASE_UNIT: Record<Dimension, Unit> = { masa: 'g', volumen: 'ml', unidad: 'ud' };
/** Unidad "comercial" con la que se expresan los precios de referencia (€/kg, €/l, €/ud). */
export const DISPLAY_UNIT: Record<Dimension, Unit> = { masa: 'kg', volumen: 'l', unidad: 'ud' };

export function isUnit(value: unknown): value is Unit {
  return typeof value === 'string' && (UNITS as readonly string[]).includes(value);
}

export function dimensionOf(unit: Unit): Dimension {
  return UNIT_INFO[unit].dimension;
}

export function unitsOf(dimension: Dimension): Unit[] {
  return UNITS.filter((u) => UNIT_INFO[u].dimension === dimension);
}

export function sameDimension(a: Unit, b: Unit): boolean {
  return dimensionOf(a) === dimensionOf(b);
}

/** Convierte una cantidad a la unidad base de su dimensión (g, ml o ud). */
export function toBase(quantity: number, unit: Unit): number {
  return quantity * UNIT_INFO[unit].factor;
}

/** Convierte una cantidad en unidad base a la unidad indicada. */
export function fromBase(baseQuantity: number, unit: Unit): number {
  return baseQuantity / UNIT_INFO[unit].factor;
}

/** Factor de una unidad respecto a la base (kg -> 1000). */
export function unitFactor(unit: Unit): number {
  return UNIT_INFO[unit].factor;
}
