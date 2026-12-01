import { createContext, useContext } from 'react';
import { DISPLAY_UNIT, dimensionOf, fromBase, unitFactor, type Dimension, type Unit } from '../../src/domain/units';
import type { Settings } from './api';
import { t } from './i18n';

export const SettingsContext = createContext<Settings>({
  currency: 'EUR',
  locale: 'fr-BE',
  defaultVatRate: 12,
  targetFoodCostPct: 30,
});

export function useSettings() {
  return useContext(SettingsContext);
}

export function useFormat() {
  const s = useSettings();
  const money = new Intl.NumberFormat(s.locale, { style: 'currency', currency: s.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money4 = new Intl.NumberFormat(s.locale, { style: 'currency', currency: s.currency, minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const num = (v: number, max = 2) => new Intl.NumberFormat(s.locale, { maximumFractionDigits: max }).format(v);

  return {
    money: (v: number | null | undefined) => (v === null || v === undefined ? '—' : money.format(v)),
    /** Precio con más decimales para importes pequeños (céntimos por gramo, etc.). */
    preciseMoney: (v: number | null | undefined) => (v === null || v === undefined ? '—' : money4.format(v)),
    num,
    pct: (v: number | null | undefined, digits = 1) =>
      v === null || v === undefined ? '—' : `${new Intl.NumberFormat(s.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)} %`,
    /** Precio por unidad base convertido a €/kg, €/l o €/ud. */
    unitPrice: (pricePerBase: number | null | undefined, dimension: Dimension) => {
      if (pricePerBase === null || pricePerBase === undefined) return '—';
      const u = DISPLAY_UNIT[dimension];
      return `${money4.format(pricePerBase * unitFactor(u))}/${t.units[u]}`;
    },
    /** Cantidad en unidad base mostrada en la unidad más legible. */
    quantity: (base: number, unitHint: Unit) => {
      const dim = dimensionOf(unitHint);
      if (dim === 'unidad') return `${num(base, 2)} ${t.units.ud}`;
      const big = DISPLAY_UNIT[dim];
      const small = dim === 'masa' ? 'g' : 'ml';
      return Math.abs(base) >= 1000 ? `${num(fromBase(base, big), 3)} ${big}` : `${num(base, 1)} ${small}`;
    },
    date: (iso: string) => new Date(iso).toLocaleString(s.locale, { dateStyle: 'medium', timeStyle: 'short' }),
  };
}

/** Acepta coma o punto decimal ("1,5" o "1.5"). Devuelve NaN si no es un número. */
export function parseDecimal(text: string): number {
  const cleaned = text.trim().replace(/\s/g, '').replace(',', '.');
  if (cleaned === '' || !/^-?\d*\.?\d*$/.test(cleaned)) return NaN;
  return Number(cleaned);
}

export function foodCostLevel(pct: number | null, target: number): 'good' | 'warn' | 'bad' | 'none' {
  if (pct === null) return 'none';
  if (pct <= target) return 'good';
  if (pct <= target + 5) return 'warn';
  return 'bad';
}
