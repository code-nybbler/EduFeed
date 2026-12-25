import { childrenOf, topLevelCategories } from '../filters.js';
import './topics.css';

const tops = topLevelCategories();
const GROUPS = [
  { id: 'general', label: 'General', options: tops.filter((c) => childrenOf(c.id).length === 0) },
  ...tops
    .filter((c) => childrenOf(c.id).length > 0)
    .map((parent) => ({
      id: parent.id,
      label: parent.label,
      options: [{ ...parent, label: parent.allLabel ?? `All ${parent.label}` }, ...childrenOf(parent.id)],
    })),
];

/** Adds or removes one topic. "All Science" and the individual sciences replace each other. */
export function toggleTopic(selected, category) {
  if (selected.includes(category.id)) return selected.filter((id) => id !== category.id);
  const covered = new Set(category.parent ? [category.parent] : childrenOf(category.id).map((c) => c.id));
  return [...selected.filter((id) => !covered.has(id)), category.id];
}

/** The grouped topic buttons, shared by the sign-up screen and the Profile page. */
export default function TopicPicker({ selected, onChange }) {
  return (
    <div className="topics">
      {GROUPS.map((group) => (
        <fieldset key={group.id} className="topic-group">
          <legend>{group.label}</legend>
          {group.options.map((c) => {
            const on = selected.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                className={`pill${on ? ' active' : ''}`}
                aria-pressed={on}
                onClick={() => onChange(toggleTopic(selected, c))}
              >
                {on ? '✓ ' : ''}
                {c.label}
              </button>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
