import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { LOSS_KEYS, suggestedSalePrice, yieldFactor, type Losses, type RecipeCost } from '../../../src/domain/costing';
import { BASE_UNIT, DISPLAY_UNIT, dimensionOf, unitFactor, type Dimension, type Unit } from '../../../src/domain/units';
import {
  api,
  type CostSnapshot,
  type Ingredient,
  type RecipeInput,
  type RecipeLineInput,
  type RecipeSummary,
} from '../api';
import { ErrorBanner, FoodCostBadge, LossesEditor, NumberField, UnitSelect } from '../components/ui';
import { useFormat, useSettings } from '../format';
import { t } from '../i18n';

type EditorLine = Omit<RecipeLineInput, 'refId'> & { key: number; refId: number | null; expanded: boolean };

let nextKey = 1;

function newLine(): EditorLine {
  return { key: nextKey++, kind: 'ingredient', refId: null, quantity: NaN, unit: 'g', basis: 'bruto', lossOverride: null, expanded: false };
}

function lossesValid(l: Losses | null) {
  return l === null || LOSS_KEYS.every((k) => Number.isFinite(l[k]) && l[k] >= 0 && l[k] < 100);
}

function lineComplete(l: EditorLine): boolean {
  return l.refId !== null && Number.isFinite(l.quantity) && l.quantity > 0 && lossesValid(l.lossOverride);
}

export function RecipeEditorPage({ id }: { id: number | null }) {
  const settings = useSettings();
  const f = useFormat();

  const [form, setForm] = useState<Omit<RecipeInput, 'lines'>>({
    name: '',
    kind: 'plato',
    category: '',
    yieldQuantity: 1,
    yieldUnit: 'kg',
    portions: 1,
    salePrice: null,
    vatRate: settings.defaultVatRate,
    notes: '',
  });
  const [lines, setLines] = useState<EditorLine[]>([newLine()]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [history, setHistory] = useState<CostSnapshot[]>([]);
  const [usedIn, setUsedIn] = useState<{ id: number; name: string }[]>([]);
  const [preview, setPreview] = useState<RecipeCost | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(id === null);

  useEffect(() => {
    api.ingredients().then(setIngredients).catch((e) => setError(e.message));
    api.recipes().then(setRecipes).catch((e) => setError(e.message));
    if (id === null) return;
    api
      .recipe(id)
      .then((r) => {
        setForm({
          name: r.name,
          kind: r.kind,
          category: r.category,
          yieldQuantity: r.yieldQuantity,
          yieldUnit: r.yieldUnit,
          portions: r.portions,
          salePrice: r.salePrice,
          vatRate: r.vatRate,
          notes: r.notes,
        });
        setLines(r.lines.map((l) => ({ ...l, key: nextKey++, expanded: false })));
        setHistory(r.history);
        setUsedIn(r.usedIn);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const ingredientById = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const recipeById = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const subRecipes = recipes.filter((r) => r.id !== id);

  const refDimension = (l: EditorLine): Dimension | undefined => {
    if (l.refId === null) return undefined;
    if (l.kind === 'ingredient') return ingredientById.get(l.refId)?.dimension;
    const r = recipeById.get(l.refId);
    return r ? dimensionOf(r.yieldUnit) : undefined;
  };

  /** Datos que se envían al servidor: los platos producen "raciones" (ud); las elaboraciones no tienen PVP. */
  const buildInput = (onlyComplete: boolean): RecipeInput => ({
    ...form,
    yieldQuantity: form.kind === 'plato' ? form.portions : form.yieldQuantity,
    yieldUnit: form.kind === 'plato' ? 'ud' : form.yieldUnit,
    portions: form.kind === 'plato' ? form.portions : 1,
    salePrice: form.kind === 'plato' ? form.salePrice : null,
    lines: lines
      .filter((l) => !onlyComplete || lineComplete(l))
      .map(({ kind, refId, quantity, unit, basis, lossOverride }) => ({ kind, refId: refId!, quantity, unit, basis, lossOverride })),
  });

  // Vista previa en vivo (el cálculo lo hace siempre el servidor con el mismo motor que al guardar).
  const previewSeq = useRef(0);
  const previewKey = JSON.stringify([form, lines.map(({ key, expanded, ...rest }) => rest)]);
  useEffect(() => {
    if (!loaded) return;
    const input = buildInput(true);
    const headerOk =
      input.portions > 0 && input.yieldQuantity > 0 && input.vatRate >= 0 && (input.salePrice === null || input.salePrice >= 0);
    if (!headerOk) {
      setPreview(null);
      return;
    }
    const seq = ++previewSeq.current;
    const timer = setTimeout(() => {
      api
        .previewRecipe({ ...input, name: input.name || '(sans nom)' }, id)
        .then((p) => {
          if (seq !== previewSeq.current) return;
          setPreview(p);
          setPreviewError(null);
        })
        .catch((e) => {
          if (seq !== previewSeq.current) return;
          setPreview(null);
          setPreviewError(e.message);
        });
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, loaded]);

  // Asocia cada línea del editor con su resultado (la vista previa solo incluye líneas completas).
  const lineResults = useMemo(() => {
    const map = new Map<number, RecipeCost['lines'][number]>();
    if (!preview) return map;
    let i = 0;
    for (const l of lines) {
      if (lineComplete(l)) {
        const r = preview.lines[i++];
        if (r) map.set(l.key, r);
      }
    }
    return map;
  }, [preview, lines]);

  const updateLine = (key: number, patch: Partial<EditorLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const chooseProduct = (key: number, value: string) => {
    if (!value) return updateLine(key, { refId: null });
    const [kind, idStr] = value.split(':') as ['ingredient' | 'recipe', string];
    const refId = Number(idStr);
    const dim = kind === 'ingredient' ? ingredientById.get(refId)?.dimension : dimensionOf(recipeById.get(refId)!.yieldUnit);
    const line = lines.find((l) => l.key === key)!;
    const unit: Unit = dim && dimensionOf(line.unit) === dim ? line.unit : BASE_UNIT[dim ?? 'masa'];
    updateLine(key, { kind, refId, unit, lossOverride: null });
  };

  const save = async () => {
    setError(null);
    setNotice(null);
    if (lines.some((l) => !lineComplete(l) && (l.refId !== null || Number.isFinite(l.quantity)))) {
      setError('Certaines lignes sont incomplètes ou contiennent des valeurs invalides. Complétez-les ou supprimez-les.');
      return;
    }
    setBusy(true);
    try {
      const input = buildInput(true);
      const saved = id === null ? await api.createRecipe(input) : await api.updateRecipe(id, input);
      if (id === null) {
        location.hash = `#/recetas/${saved.id}`;
      } else {
        setHistory(saved.history);
        setUsedIn(saved.usedIn);
        setNotice(t.common.saved);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (id === null || !confirm(t.common.confirmDelete)) return;
    try {
      await api.deleteRecipe(id);
      location.hash = '#/recetas';
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const isDish = form.kind === 'plato';
  const yieldDim = dimensionOf(form.yieldUnit);
  const suggested = preview && isDish ? suggestedSalePrice(preview.costPerPortion, settings.targetFoodCostPct, form.vatRate) : null;

  return (
    <>
      <div className="page-header">
        <div>
          <a href="#/recetas" className="back">
            ← {t.recipes.title}
          </a>
          <h1>{form.name || t.recipes.new}</h1>
        </div>
        <div className="actions">
          {id !== null && (
            <button className="btn danger ghost" onClick={remove}>
              {t.common.delete}
            </button>
          )}
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? t.common.saving : t.common.save}
          </button>
        </div>
      </div>
      <ErrorBanner message={error} />
      {notice && <div className="notice">{notice}</div>}

      <div className="editor-layout">
        <aside className="editor-summary card pad">
          <h2>{t.recipes.summary}</h2>
          {previewError && <div className="error-banner small">{previewError}</div>}
          <dl className="summary">
            <div className="sum-item">
              <dt>{t.recipes.totalCost}</dt>
              <dd className="big">{f.money(preview?.totalCost)}</dd>
            </div>
            {isDish ? (
              <>
                <div className="sum-item">
                  <dt>{t.recipes.costPerPortion}</dt>
                  <dd className="big">{f.money(preview?.costPerPortion)}</dd>
                </div>
                <div className="sum-item">
                  <dt>{t.recipes.salePriceNet}</dt>
                  <dd>{f.money(preview?.salePriceNet)}</dd>
                </div>
                <div className="sum-item">
                  <dt>{t.recipes.foodCost}</dt>
                  <dd>
                  <FoodCostBadge pct={preview?.foodCostPct ?? null} />
                  <small className="muted">
                    {' '}
                    {t.recipes.target} {f.pct(settings.targetFoodCostPct, 0)}
                  </small>
                </dd>
                </div>
                <div className="sum-item">
                  <dt>{t.recipes.margin}</dt>
                  <dd>{f.money(preview?.grossMargin)}</dd>
                </div>
                <div className="sum-item">
                  <dt>{t.recipes.marginPct}</dt>
                  <dd>{f.pct(preview?.grossMarginPct)}</dd>
                </div>
                <div className="sum-item">
                  <dt>{t.recipes.suggested}</dt>
                  <dd>
                  {f.money(suggested)}
                  <small className="muted"> ({f.pct(settings.targetFoodCostPct, 0)})</small>
                </dd>
                </div>
              </>
            ) : (
              <>
                <div className="sum-item">
                  <dt>
                  {t.recipes.costPer} {DISPLAY_UNIT[yieldDim]}
                </dt>
                  <dd className="big">
                  {preview ? f.preciseMoney(preview.costPerYieldBase * unitFactor(DISPLAY_UNIT[yieldDim])) : '—'}
                </dd>
                </div>
              </>
            )}
          </dl>
          {isDish && preview && preview.foodCostPct === null && <p className="hint">{t.recipes.noSalePrice}</p>}
        </aside>
        <div className="editor-main">
          <section className="card pad">
            <div className="form-grid">
              <label className="field span-2">
                <span>{t.common.name}</span>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="field">
                <span>{t.recipes.kind}</span>
                <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as RecipeInput['kind'] })}>
                  <option value="plato">{t.recipes.plato}</option>
                  <option value="elaboracion">{t.recipes.elaboracion}</option>
                </select>
              </label>
              <label className="field">
                <span>{t.common.category}</span>
                <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              </label>
              {isDish ? (
                <>
                  <label className="field">
                    <span>{t.recipes.portions}</span>
                    <NumberField value={form.portions} min={0} onChange={(v) => setForm({ ...form, portions: v })} />
                  </label>
                  <label className="field">
                    <span>{t.recipes.salePriceVat}</span>
                    <NumberField
                      value={form.salePrice}
                      allowEmpty
                      min={0}
                      suffix="€"
                      onChange={(v) => setForm({ ...form, salePrice: Number.isNaN(v) ? null : v })}
                    />
                  </label>
                  <label className="field">
                    <span>{t.recipes.vat}</span>
                    <NumberField value={form.vatRate} min={0} suffix="%" onChange={(v) => setForm({ ...form, vatRate: v })} />
                  </label>
                </>
              ) : (
                <label className="field">
                  <span>{t.recipes.yield}</span>
                  <div className="inline">
                    <NumberField value={form.yieldQuantity} min={0} onChange={(v) => setForm({ ...form, yieldQuantity: v })} />
                    <UnitSelect value={form.yieldUnit} onChange={(u) => setForm({ ...form, yieldUnit: u })} />
                  </div>
                </label>
              )}
            </div>
          </section>

          <section className="card">
            <div className="section-title">
              <h2>{t.recipes.lines}</h2>
              <button className="btn small" onClick={() => setLines([...lines, newLine()])}>
                + {t.recipes.addLine}
              </button>
            </div>
            <div className="table-wrap">
              <table className="data lines">
                <thead>
                  <tr>
                    <th>{t.recipes.product}</th>
                    <th>{t.recipes.quantity}</th>
                    <th>{t.recipes.basis}</th>
                    <th className="num">{t.losses.yield}</th>
                    <th className="num">{t.recipes.gross}</th>
                    <th className="num">{t.recipes.net}</th>
                    <th className="num">{t.recipes.purchasePrice}</th>
                    <th className="num">{t.recipes.realPrice}</th>
                    <th className="num">{t.recipes.cost}</th>
                    <th className="num">{t.recipes.share}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const dim = refDimension(l);
                    const r = lineResults.get(l.key);
                    const ing = l.kind === 'ingredient' && l.refId !== null ? ingredientById.get(l.refId) : undefined;
                    const effectiveLosses = l.lossOverride ?? ing?.losses ?? null;
                    const yf = effectiveLosses && lossesValid(effectiveLosses) ? yieldFactor(effectiveLosses) : 1;
                    return (
                      <Fragment key={l.key}>
                        <tr className={l.refId !== null && !lineComplete(l) ? 'incomplete' : ''}>
                          <td className="product-cell">
                            <select
                              value={l.refId === null ? '' : `${l.kind}:${l.refId}`}
                              onChange={(e) => chooseProduct(l.key, e.target.value)}
                              aria-label={t.recipes.product}
                            >
                              <option value="">{t.recipes.choose}</option>
                              <optgroup label={t.recipes.ingredientsGroup}>
                                {ingredients.map((i) => (
                                  <option key={i.id} value={`ingredient:${i.id}`}>
                                    {i.name}
                                  </option>
                                ))}
                              </optgroup>
                              {subRecipes.length > 0 && (
                                <optgroup label={t.recipes.subrecipesGroup}>
                                  {subRecipes.map((s) => (
                                    <option key={s.id} value={`recipe:${s.id}`}>
                                      {s.name}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          </td>
                          <td>
                            <div className="inline">
                              <NumberField
                                className="qty"
                                value={Number.isNaN(l.quantity) ? null : l.quantity}
                                min={0}
                                ariaLabel={t.recipes.quantity}
                                onChange={(v) => updateLine(l.key, { quantity: v })}
                              />
                              <UnitSelect value={l.unit} dimension={dim} onChange={(u) => updateLine(l.key, { unit: u })} />
                            </div>
                          </td>
                          <td>
                            <select value={l.basis} onChange={(e) => updateLine(l.key, { basis: e.target.value as EditorLine['basis'] })}>
                              <option value="bruto">{t.recipes.bruto}</option>
                              <option value="neto">{t.recipes.neto}</option>
                            </select>
                          </td>
                          <td className="num">
                            <button
                              className={`link-btn ${l.lossOverride ? 'custom' : ''}`}
                              onClick={() => updateLine(l.key, { expanded: !l.expanded })}
                              title={t.losses.title}
                            >
                              {f.pct(yf * 100)}
                              {l.lossOverride ? ' *' : ''}
                            </button>
                          </td>
                          <td className="num">{r ? f.quantity(r.grossBase, l.unit) : '—'}</td>
                          <td className="num">{r ? f.quantity(r.netBase, l.unit) : '—'}</td>
                          <td className="num">{r && dim ? f.unitPrice(r.pricePerBase, dim) : '—'}</td>
                          <td className="num">{r && dim ? f.unitPrice(r.realPricePerNetBase, dim) : '—'}</td>
                          <td className="num strong">{r ? f.money(r.cost) : '—'}</td>
                          <td className="num muted">{r ? f.pct(r.shareOfTotal) : '—'}</td>
                          <td>
                            <button
                              className="icon-btn"
                              aria-label={t.common.delete}
                              onClick={() => setLines(lines.filter((x) => x.key !== l.key))}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                        {l.expanded && (
                          <tr className="expand-row">
                            <td colSpan={11}>
                              <label className="checkbox">
                                <input
                                  type="checkbox"
                                  checked={l.lossOverride !== null}
                                  onChange={(e) =>
                                    updateLine(l.key, {
                                      lossOverride: e.target.checked ? { ...(ing?.losses ?? { cleaning: 0, peeling: 0, cooking: 0, preparation: 0 }) } : null,
                                    })
                                  }
                                />
                                {t.recipes.customLosses}
                              </label>
                              {l.lossOverride ? (
                                <LossesEditor value={l.lossOverride} onChange={(lo) => updateLine(l.key, { lossOverride: lo })} />
                              ) : (
                                <p className="hint">
                                  {l.kind === 'ingredient'
                                    ? `${t.recipes.defaultLosses}: ${
                                        ing ? LOSS_KEYS.map((k) => `${t.losses[k]} ${f.pct(ing.losses[k], 0)}`).join(' · ') : '—'
                                      }`
                                    : t.recipes.noLosses}
                                </p>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {ingredients.length === 0 && (
              <p className="hint pad">
                No hay ingredientes todavía. <a href="#/ingredientes">Crea ingredientes</a> para añadirlos a la receta.
              </p>
            )}
          </section>

          <section className="card pad">
            <label className="field">
              <span>{t.common.notes}</span>
              <textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
          </section>

          {id !== null && (
            <section className="card">
              <div className="section-title">
                <h2>{t.recipes.history}</h2>
              </div>
              {usedIn.length > 0 && (
                <p className="pad-x">
                  <span className="muted">{t.recipes.usedIn}: </span>
                  {usedIn.map((u, i) => (
                    <span key={u.id}>
                      {i > 0 && ', '}
                      <a href={`#/recetas/${u.id}`}>{u.name}</a>
                    </span>
                  ))}
                </p>
              )}
              <div className="table-wrap">
                <table className="data small">
                  <thead>
                    <tr>
                      <th>{t.ingredients.date}</th>
                      <th>{t.recipes.reason}</th>
                      <th className="num">{t.recipes.totalCost}</th>
                      <th className="num">{t.recipes.costPerPortion}</th>
                      <th className="num">{t.recipes.foodCost}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={i}>
                        <td>{f.date(h.createdAt)}</td>
                        <td>{h.reason}</td>
                        <td className="num">{f.money(h.totalCost)}</td>
                        <td className="num">{f.money(h.costPerPortion)}</td>
                        <td className="num">{f.pct(h.foodCostPct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

      </div>
    </>
  );
}
