import { useEffect, useMemo, useState } from 'react';
import { NO_LOSSES, ingredientPricePerBase, yieldFactor } from '../../../src/domain/costing';
import { dimensionOf } from '../../../src/domain/units';
import { api, type Ingredient, type IngredientDetail, type IngredientInput } from '../api';
import { ErrorBanner, LossesEditor, Modal, NumberField, PageHeader, UnitSelect } from '../components/ui';
import { useFormat } from '../format';
import { t } from '../i18n';

const EMPTY: IngredientInput = {
  name: '',
  category: '',
  notes: '',
  packQuantity: 1,
  packUnit: 'kg',
  packPrice: NaN,
  losses: { ...NO_LOSSES },
};

export function IngredientsPage() {
  const f = useFormat();
  const [items, setItems] = useState<Ingredient[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<number | 'new' | null>(null);

  const load = () => api.ingredients().then(setItems).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const categories = useMemo(
    () => [...new Set((items ?? []).map((i) => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [items],
  );
  const filtered = (items ?? []).filter(
    (i) =>
      (!category || i.category === category) &&
      i.name.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es')),
  );

  return (
    <>
      <PageHeader
        title={t.ingredients.title}
        subtitle={t.ingredients.subtitle}
        actions={
          <button className="btn primary" onClick={() => setEditing('new')}>
            + {t.ingredients.new}
          </button>
        }
      />
      <ErrorBanner message={error} />
      <div className="toolbar">
        <input className="search" placeholder={t.common.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t.common.category}>
          <option value="">{t.common.all}</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {items === null ? (
        <p className="muted">{t.common.loading}</p>
      ) : items.length === 0 ? (
        <div className="empty card">{t.ingredients.empty}</div>
      ) : (
        <div className="card table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>{t.common.name}</th>
                <th>{t.common.category}</th>
                <th>{t.ingredients.pack}</th>
                <th className="num">{t.ingredients.pricePerUnit}</th>
                <th className="num">{t.losses.yield}</th>
                <th className="num">{t.ingredients.realCost}</th>
                <th className="num">{t.ingredients.usedIn}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr key={i.id} className="clickable" onClick={() => setEditing(i.id)}>
                  <td className="strong">{i.name}</td>
                  <td className="muted">{i.category || '—'}</td>
                  <td>
                    {f.num(i.packQuantity, 3)} {i.packUnit} · {f.money(i.packPrice)}
                  </td>
                  <td className="num">{f.unitPrice(i.pricePerBase, i.dimension)}</td>
                  <td className="num">{f.pct(i.yieldFactor * 100)}</td>
                  <td className="num strong">{f.unitPrice(i.realPricePerNetBase, i.dimension)}</td>
                  <td className="num">{i.usedInCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== null && (
        <IngredientModal
          id={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}

function IngredientModal(props: { id: number | null; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const f = useFormat();
  const [form, setForm] = useState<IngredientInput>(EMPTY);
  const [detail, setDetail] = useState<IngredientDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (props.id === null) return;
    api
      .ingredient(props.id)
      .then((d) => {
        setDetail(d);
        setForm({ name: d.name, category: d.category, notes: d.notes, packQuantity: d.packQuantity, packUnit: d.packUnit, packPrice: d.packPrice, losses: d.losses });
      })
      .catch((e) => setError(e.message));
  }, [props.id]);

  const set = <K extends keyof IngredientInput>(k: K, v: IngredientInput[K]) => setForm((s) => ({ ...s, [k]: v }));

  let pricePerBase: number | null = null;
  let yf: number | null = null;
  try {
    if (form.packQuantity > 0 && form.packPrice >= 0) pricePerBase = ingredientPricePerBase(form);
    const y = yieldFactor(form.losses);
    if (y > 0 && y <= 1) yf = y;
  } catch {
    /* valores incompletos */
  }
  const dim = dimensionOf(form.packUnit);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (props.id === null) await api.createIngredient(form);
      else await api.updateIngredient(props.id, form);
      props.onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (props.id === null || !confirm(t.common.confirmDelete)) return;
    try {
      await api.deleteIngredient(props.id);
      props.onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Modal
      title={props.id === null ? t.ingredients.new : t.ingredients.edit}
      onClose={props.onClose}
      wide
      footer={
        <>
          {props.id !== null && (
            <button className="btn danger ghost" onClick={remove}>
              {t.common.delete}
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>
            {t.common.cancel}
          </button>
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? t.common.saving : t.common.save}
          </button>
        </>
      }
    >
      <ErrorBanner message={error} />
      <div className="form-grid">
        <label className="field span-2">
          <span>{t.common.name}</span>
          <input value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>{t.common.category}</span>
          <input list="ingredient-categories" value={form.category} onChange={(e) => set('category', e.target.value)} />
          <datalist id="ingredient-categories">
            {props.categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>

      <h3>{t.ingredients.pack}</h3>
      <div className="form-grid">
        <label className="field">
          <span>{t.ingredients.packQuantity}</span>
          <NumberField value={form.packQuantity} min={0} onChange={(v) => set('packQuantity', v)} />
        </label>
        <label className="field">
          <span>{t.ingredients.packUnit}</span>
          <UnitSelect value={form.packUnit} onChange={(u) => set('packUnit', u)} />
        </label>
        <label className="field">
          <span>{t.ingredients.packPrice}</span>
          <NumberField value={Number.isNaN(form.packPrice) ? null : form.packPrice} min={0} suffix="€" onChange={(v) => set('packPrice', v)} />
        </label>
      </div>

      <h3>{t.losses.title}</h3>
      <LossesEditor value={form.losses} onChange={(l) => set('losses', l)} />

      <div className="kpi-row compact">
        <div className="kpi">
          <span>{t.ingredients.pricePerUnit}</span>
          <strong>{f.unitPrice(pricePerBase, dim)}</strong>
        </div>
        <div className="kpi">
          <span>{t.losses.yield}</span>
          <strong>{yf !== null ? f.pct(yf * 100) : '—'}</strong>
        </div>
        <div className="kpi accent">
          <span>{t.ingredients.realCost}</span>
          <strong>{pricePerBase !== null && yf ? f.unitPrice(pricePerBase / yf, dim) : '—'}</strong>
        </div>
      </div>

      <label className="field">
        <span>{t.common.notes}</span>
        <textarea rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
      </label>

      {detail && (
        <>
          <p className="hint">{t.ingredients.priceChangeNote}</p>
          {detail.usedIn.length > 0 && (
            <p>
              <span className="muted">{t.ingredients.usedInRecipes}: </span>
              {detail.usedIn.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && ', '}
                  <a href={`#/recetas/${r.id}`}>{r.name}</a>
                </span>
              ))}
            </p>
          )}
          <h3>{t.ingredients.priceHistory}</h3>
          <table className="data small">
            <thead>
              <tr>
                <th>{t.ingredients.date}</th>
                <th>{t.ingredients.pack}</th>
                <th className="num">{t.ingredients.pricePerUnit}</th>
              </tr>
            </thead>
            <tbody>
              {detail.priceHistory.map((p, i) => (
                <tr key={i}>
                  <td>{f.date(p.validFrom)}</td>
                  <td>
                    {f.num(p.packQuantity, 3)} {p.packUnit} · {f.money(p.packPrice)}
                  </td>
                  <td className="num">{f.unitPrice(p.pricePerBase, dimensionOf(p.packUnit))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}
