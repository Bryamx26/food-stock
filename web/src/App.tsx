import { useEffect, useState, type ReactElement } from 'react';
import { api, type Settings } from './api';
import { SettingsContext } from './format';
import { t } from './i18n';
import { IngredientsPage } from './pages/Ingredients';
import { RecipeEditorPage } from './pages/RecipeEditor';
import { RecipesPage } from './pages/Recipes';
import { SettingsPage } from './pages/Settings';

function useHashRoute() {
  const [hash, setHash] = useState(location.hash || '#/recetas');
  useEffect(() => {
    const on = () => setHash(location.hash || '#/recetas');
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#/, '');
}

const NAV = [
  { href: '#/recetas', label: t.nav.recipes, icon: '📋', match: '/recetas' },
  { href: '#/ingredientes', label: t.nav.ingredients, icon: '🥕', match: '/ingredientes' },
  { href: '#/ajustes', label: t.nav.settings, icon: '⚙️', match: '/ajustes' },
];
// Módulos planificados (ver README). Se muestran desactivados, sin datos simulados.
const ROADMAP = [t.nav.inventory, t.nav.suppliers, t.nav.orders, t.nav.sales, t.nav.analytics];

export function App() {
  const route = useHashRoute();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    api.settings().then(setSettings).catch((e) => setError(e.message));
  }, []);
  useEffect(() => setMenuOpen(false), [route]);

  let page: ReactElement | null = null;
  const recipeMatch = route.match(/^\/recetas\/(nueva|\d+)$/);
  if (recipeMatch) {
    const id = recipeMatch[1] === 'nueva' ? null : Number(recipeMatch[1]);
    page = <RecipeEditorPage key={route} id={id} />;
  } else if (route.startsWith('/ingredientes')) page = <IngredientsPage />;
  else if (route.startsWith('/ajustes')) page = <SettingsPage onSaved={setSettings} />;
  else page = <RecipesPage />;

  return (
    <div className={`shell ${menuOpen ? 'menu-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">€</span>
          <div>
            <strong>{t.app.name}</strong>
            <small>{t.app.tagline}</small>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className={route.startsWith(n.match) ? 'active' : ''}>
              <span className="nav-icon">{n.icon}</span>
              {n.label}
            </a>
          ))}
        </nav>
        <div className="roadmap">
          <small>{t.nav.soon}</small>
          {ROADMAP.map((r) => (
            <span key={r} className="disabled">
              {r}
            </span>
          ))}
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menú">
            ☰
          </button>
          <strong>{t.app.name}</strong>
        </header>
        <main className="content">
          {error && <div className="error-banner">No se puede conectar con el servidor: {error}</div>}
          {settings && <SettingsContext.Provider value={settings}>{page}</SettingsContext.Provider>}
        </main>
      </div>
      <div className="scrim" onClick={() => setMenuOpen(false)} />
    </div>
  );
}
