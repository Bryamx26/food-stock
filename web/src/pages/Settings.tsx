import { useState } from 'react';
import { api, type Settings } from '../api';
import { ErrorBanner, NumberField, PageHeader } from '../components/ui';
import { useSettings } from '../format';
import { t } from '../i18n';

const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];
const LOCALES = [
  ['es-ES', 'Español (España)'],
  ['nl-BE', 'Nederlands (België)'],
  ['fr-BE', 'Français (Belgique)'],
  ['en-GB', 'English (UK)'],
];

export function SettingsPage({ onSaved }: { onSaved: (s: Settings) => void }) {
  const current = useSettings();
  const [form, setForm] = useState<Settings>(current);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    setNotice(null);
    try {
      const saved = await api.saveSettings(form);
      onSaved(saved);
      setNotice(t.common.saved);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader title={t.settings.title} actions={<button className="btn primary" onClick={save}>{t.common.save}</button>} />
      <ErrorBanner message={error} />
      {notice && <div className="notice">{notice}</div>}
      <section className="card pad settings">
        <div className="form-grid">
          <label className="field">
            <span>{t.settings.currency}</span>
            <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t.settings.locale}</span>
            <select value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value })}>
              {LOCALES.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t.settings.defaultVat}</span>
            <NumberField value={form.defaultVatRate} min={0} suffix="%" onChange={(v) => setForm({ ...form, defaultVatRate: v })} />
          </label>
          <label className="field">
            <span>{t.settings.target}</span>
            <NumberField value={form.targetFoodCostPct} min={1} suffix="%" onChange={(v) => setForm({ ...form, targetFoodCostPct: v })} />
          </label>
        </div>
        <p className="hint">{t.settings.targetHelp}</p>
      </section>
    </>
  );
}
