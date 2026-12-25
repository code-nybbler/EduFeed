import { useEffect, useRef, useState } from 'react';
import TopicPicker from './TopicPicker.jsx';

/** Full-screen topic choice shown after a person's first sign-in. `onDone([])` means they skipped. */
export default function Onboarding({ onDone }) {
  const [selected, setSelected] = useState([]);
  const root = useRef(null);

  // Keep the page behind from scrolling or taking focus while this is open.
  useEffect(() => {
    const behind = [...root.current.parentElement.children].filter((el) => el !== root.current);
    const overflow = document.body.style.overflow;
    behind.forEach((el) => el.setAttribute('inert', ''));
    document.body.style.overflow = 'hidden';
    root.current.focus();
    return () => {
      behind.forEach((el) => el.removeAttribute('inert'));
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <div ref={root} className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" tabIndex={-1}>
      <div className="onboarding-panel">
        <h2 id="onboarding-title" className="card-title">
          What are you curious about?
        </h2>
        <p className="topics-note">
          Pick a few topics to get your feed started. It keeps learning from what you like and save, and you can change
          these any time on your Profile page.
        </p>
        <TopicPicker selected={selected} onChange={setSelected} />
        <div className="onboarding-actions">
          <button type="button" className="linkish" onClick={() => onDone([])}>
            Skip for now
          </button>
          <button type="button" className="action on" disabled={selected.length === 0} onClick={() => onDone(selected)}>
            {selected.length === 0 ? 'Pick a topic' : `Start exploring (${selected.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
