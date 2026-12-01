import { useEffect, useState, type ReactNode } from 'react';
import { LOSS_KEYS, yieldFactor, type Losses } from '../../../src/domain/costing';
import { UNITS, unitsOf, type Dimension, type Unit } from '../../../src/domain/units';
import { foodCostLevel, parseDecimal, useFormat, useSettings } from '../format';
import { t } from '../i18n';

/** Campo numérico que acepta coma decimal. Llama a onChange con NaN si el texto no es válido. */
export function NumberField(props: {
  value: number | null;
  onChange: (v: number) => void;
  min?: number;
  placeholder?: string;
  suffix?: string;
  className?: string;
  ariaLabel?: string;
  allowEmpty?: boolean;
}) {
  const { value, onChange } = props;
  const [text, setText] = useState(value === null || Number.isNaN(value) ? '' : String(value).replace('.', ','));
  useEffect(() => {
    const current = parseDecimal(text);
    if (value === null) {
      if (text !== '' && !Number.isNaN(current)) setText('');
    } else if (!Number.isNaN(value) && current !== value) {
      setText(String(value).replace('.', ','));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const parsed = parseDecimal(text);
  const invalid = text !== '' ? Number.isNaN(parsed) || (props.min !== undefined && parsed < props.min) : !props.allowEmpty;
  return (
    <span className={`num-field ${invalid ? 'invalid' : ''} ${props.className ?? ''}`}>
      <input
        inputMode="decimal"
        aria-label={props.ariaLabel}
        placeholder={props.placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parseDecimal(e.target.value));
        }}
      />
      {props.suffix && <span className="suffix">{props.suffix}</span>}
    </span>
  );
}

export function UnitSelect(props: { value: Unit; onChange: (u: Unit) => void; dimension?: Dimension; ariaLabel?: string }) {
  const options = props.dimension ? unitsOf(props.dimension) : [...UNITS];
  return (
    <select aria-label={props.ariaLabel} value={props.value} onChange={(e) => props.onChange(e.target.value as Unit)}>
      {options.map((u) => (
        <option key={u} value={u}>
          {t.units[u]}
        </option>
      ))}
    </select>
  );
}

export function LossesEditor(props: { value: Losses; onChange: (l: Losses) => void }) {
  const f = useFormat();
  const yf = yieldFactor(props.value);
  return (
    <div className="losses-editor">
      <div className="losses-grid">
        {LOSS_KEYS.map((k) => (
          <label key={k} className="field">
            <span>{t.losses[k]}</span>
            <NumberField
              value={props.value[k]}
              min={0}
              suffix="%"
              onChange={(v) => props.onChange({ ...props.value, [k]: v })}
            />
          </label>
        ))}
        <div className="field yield-box">
          <span>{t.losses.yield}</span>
          <strong>{Number.isFinite(yf) ? f.pct(yf * 100) : '—'}</strong>
        </div>
      </div>
      <p className="hint">{t.losses.help}</p>
    </div>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${props.wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <header>
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} aria-label={t.common.cancel}>
            ×
          </button>
        </header>
        <div className="modal-body">{props.children}</div>
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}

export function FoodCostBadge({ pct }: { pct: number | null }) {
  const s = useSettings();
  const f = useFormat();
  const level = foodCostLevel(pct, s.targetFoodCostPct);
  return <span className={`badge fc-${level}`}>{f.pct(pct)}</span>;
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="error-banner">{message}</div>;
}

export function PageHeader(props: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{props.title}</h1>
        {props.subtitle && <p className="muted">{props.subtitle}</p>}
      </div>
      {props.actions && <div className="actions">{props.actions}</div>}
    </div>
  );
}
