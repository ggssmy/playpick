import { Check, Palette } from 'lucide-react';

/**
 * Built-in PlayPick themes. The `swatch` value is a CSS background used for
 * the small color preview inside each button.
 */
export const THEME_OPTIONS = [
  {
    id: 'classic',
    label: '原野',
    accent: '#d6ff4b',
    swatch: 'linear-gradient(135deg, #0b0d0a 0%, #1a1f16 42%, #d6ff4b 42%, #e4ff7d 100%)',
  },
  {
    id: 'aurora',
    label: '极光',
    accent: '#67e8f9',
    swatch: 'linear-gradient(135deg, #071026 0%, #1e3a8a 30%, #22d3ee 58%, #f472b6 100%)',
  },
  {
    id: 'sky',
    label: '晴空',
    accent: '#2563eb',
    swatch: 'linear-gradient(135deg, #e0f2fe 0%, #93c5fd 38%, #ffffff 62%, #fbcfe8 100%)',
  },
  {
    id: 'midnight',
    label: '夜幕',
    accent: '#a78bfa',
    swatch: 'linear-gradient(135deg, #05060c 0%, #1e1b4b 42%, #6366f1 70%, #a78bfa 100%)',
  },
  {
    id: 'sakura',
    label: '樱雾',
    accent: '#ff8fb8',
    swatch: 'linear-gradient(135deg, #240d1f 0%, #6d2852 40%, #ff8fb8 68%, #ffd1e3 100%)',
  },
];

const FALLBACK_SWATCH = 'linear-gradient(135deg, #0f172a 0%, #38bdf8 55%, #f472b6 100%)';

/**
 * `themes` is optional. Accepts either theme ids or objects shaped like
 * `{ id, label?, swatch? }`. Unknown/omitted labels and swatches fall back to
 * the built-in options, so `<ThemeSwitcher theme={theme} onChange={setTheme} />`
 * is all an integration needs.
 */
function normalizeThemes(themes) {
  if (!Array.isArray(themes) || themes.length === 0) return THEME_OPTIONS;

  const seen = new Set();
  const options = [];

  for (const entry of themes) {
    let id = null;
    let label;
    let swatch;

    if (typeof entry === 'string') {
      id = entry.trim();
    } else if (entry && typeof entry === 'object' && typeof entry.id === 'string') {
      id = entry.id.trim();
      label = typeof entry.label === 'string' ? entry.label.trim() : undefined;
      swatch = typeof entry.swatch === 'string' ? entry.swatch.trim() : undefined;
    }

    if (!id || seen.has(id)) continue;
    seen.add(id);

    const known = THEME_OPTIONS.find((option) => option.id === id);
    options.push({
      id,
      label: label || known?.label || id,
      swatch: swatch || known?.swatch || FALLBACK_SWATCH,
    });
  }

  return options.length > 0 ? options : THEME_OPTIONS;
}

/**
 * Compact, controlled theme selector.
 *
 * @param {object} props
 * @param {string} [props.theme] Active theme id; defaults to the recommended "aurora".
 * @param {(themeId: string) => void} [props.onChange] Called with the newly selected theme id.
 * @param {Array<string | { id: string, label?: string, swatch?: string }>} [props.themes] Optional overrides.
 */
export function ThemeSwitcher({ theme = 'aurora', onChange, themes }) {
  const options = normalizeThemes(themes);
  const activeId = typeof theme === 'string' && theme ? theme : 'aurora';
  const activeOption =
    options.find((option) => option.id === activeId) ||
    THEME_OPTIONS.find((option) => option.id === activeId);
  const activeLabel = activeOption?.label || activeId;

  return (
    <div className="theme-switcher" role="group" aria-label="界面主题">
      <Palette className="theme-switcher__icon" size={15} aria-hidden="true" />
      <span className="theme-switcher__current" aria-hidden="true">
        {activeLabel}
      </span>
      <div className="theme-switcher__options">
        {options.map((option) => {
          const active = option.id === activeId;
          return (
            <button
              key={option.id}
              type="button"
              className={`theme-switcher__option${active ? ' is-active' : ''}`}
              aria-label={`切换到${option.label}主题`}
              aria-pressed={active}
              title={`${option.label} · ${option.id}`}
              onClick={() => {
                if (!active) onChange?.(option.id);
              }}
            >
              <span
                className="theme-switcher__swatch"
                style={{ background: option.swatch }}
                aria-hidden="true"
              >
                {active ? (
                  <span className="theme-switcher__check">
                    <Check size={10} strokeWidth={3.2} aria-hidden="true" />
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default ThemeSwitcher;
