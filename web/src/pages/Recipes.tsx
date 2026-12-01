import { useEffect, useMemo, useState } from 'react';
import { DISPLAY_UNIT, dimensionOf, unitFactor } from '../../../src/domain/units';
import { api, type RecipeKind, type RecipeSummary } from '../api';
import { ErrorBanner, FoodCostBadge, PageHeader } from '../components/ui';
import { useFormat, useSettings } from '../format';
import { t } from '../i18n';

export function RecipesPage() {
  const f = useFormat();
  const settings = useSettings();
  const [items, setItems] = useState<RecipeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<RecipeKind | ''>('');

  useEffect(() => {
    api.recipes().then(setItems).catch((e) => setError(e.message));
  }, []);

  const filtered = (items ?? []).filter(
    (r) => (!kind || r.kind === kind) && r.name.toLocaleLowerCase('fr').includes(query.trim().toLocaleLowerCase('fr')),
  );

  const stats = useMemo(() => {
    const dishes = (items ?? []).filter((r) => r.kind === 'plato');
    const priced = dishes.filter((r) => r.foodCostPct !== null);
    return {
      dishes: dishes.length,
      preps: (items ?? []).length - dishes.length,
      avg: priced.length ? priced.reduce((s, r) => s + r.foodCostPct!, 0) / priced.length : null,
      over: priced.filter((r) => r.foodCostPct! > settings.targetFoodCostPct).length,
    };
  }, [items, settings.targetFoodCostPct]);

  return (
    <>
      <PageHeader
        title={t.recipes.title}
        subtitle={t.recipes.subtitle}
        actions={
          <a className="btn primary" href="#/recetas/nueva">
            + {t.recipes.new}
          </a>
        }
      />
      <ErrorBanner message={error} />

      {items && items.length > 0 && (
        <div className="kpi-row">
          <div className="kpi">
            <span>{t.recipes.dishesCount}</span>
            <strong>{stats.dishes}</strong>
          </div>
          <div className="kpi">
            <span>{t.recipes.prepsCount}</span>
            <strong>{stats.preps}</strong>
          </div>
          <div className="kpi" title={t.recipes.avgFoodCostHint}>
            <span>{t.recipes.avgFoodCost}</span>
            <strong>{f.pct(stats.avg)}</strong>
            <small className="muted">
              {t.recipes.target} {f.pct(settings.targetFoodCostPct, 0)}
              {stats.over > 0 && ` · ${stats.over} por encima`}
            </small>
          </div>
        </div>
      )}

      <div className="toolbar">
        <input className="search" placeholder={t.common.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="segmented">
          {(['', 'plato', 'elaboracion'] as const).map((k) => (
            <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
              {k === '' ? t.common.all : k === 'plato' ? t.recipes.platos : t.recipes.elaboraciones}
            </button>
          ))}
        </div>
      </div>

      {items === null ? (
        <p className="muted">{t.common.loading}</p>
      ) : items.length === 0 ? (
        <div className="empty card">{t.recipes.empty}</div>
      ) : (
        <div className="card table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>{t.common.name}</th>
                <th>{t.recipes.kind}</th>
                <th className="num">{t.recipes.totalCost}</th>
                <th className="num">{t.recipes.costPerPortion}</th>
                <th className="num">{t.recipes.salePrice}</th>
                <th className="num">{t.recipes.foodCost}</th>
                <th className="num">{t.recipes.margin}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const dim = dimensionOf(r.yieldUnit);
                const u = DISPLAY_UNIT[dim];
                return (
                  <tr key={r.id} className="clickable" onClick={() => (location.hash = `#/recetas/${r.id}`)}>
                    <td>
                      <div className="strong">{r.name}</div>
                      {r.category && <div className="muted small">{r.category}</div>}
                      {r.error && <div className="error-text small">{r.error}</div>}
                    </td>
                    <td>
                      <span className={`tag ${r.kind}`}>{r.kind === 'plato' ? t.recipes.plato : t.recipes.elaboracion}</span>
                    </td>
                    <td className="num">{f.money(r.totalCost)}</td>
                    <td className="num">
                      {r.kind === 'plato' || r.costPerYieldBase === null
                        ? f.money(r.costPerPortion)
                        : `${f.preciseMoney(r.costPerYieldBase * unitFactor(u))}/${u}`}
                    </td>
                    <td className="num">{f.money(r.salePrice)}</td>
                    <td className="num">{r.kind === 'plato' ? <FoodCostBadge pct={r.foodCostPct} /> : '—'}</td>
                    <td className="num">{f.money(r.grossMargin)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
