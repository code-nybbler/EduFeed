import { SOURCES } from '../origins.js';

/** On/off buttons for each source. The last one left on can't be turned off. */
export default function SourceToggles({ hidden, onChange }) {
  const lastOne = SOURCES.filter((s) => !hidden.includes(s.id)).length === 1;
  return (
    <div className="collections" role="group" aria-label="Sources">
      <ul className="pills">
        {SOURCES.map((s) => {
          const on = !hidden.includes(s.id);
          return (
            <li key={s.id}>
              <button
                type="button"
                className={`pill${on ? ' active' : ''}`}
                aria-pressed={on}
                disabled={on && lastOne}
                title={on && lastOne ? 'At least one source has to stay on' : undefined}
                onClick={() => onChange(on ? [...hidden, s.id] : hidden.filter((id) => id !== s.id))}
              >
                {on ? '✓ ' : ''}
                {s.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
