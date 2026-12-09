import { useEffect, useRef, useState } from 'react';
import { Clock3 } from 'lucide-react';

const IDLE_LIMIT = 15 * 60;   // seconds without input before sign-out (matches SESSION_LIFETIME=15)
const WARN_AT = 60;           // show the warning for the last 60 seconds
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];

/** Signs the user out after 15 minutes without mouse, keyboard, or touch input, with a 60-second warning. */
export function IdleTimeout({ onTimeout }) {
  const last = useRef(Date.now());
  const [left, setLeft] = useState(IDLE_LIMIT);
  const fired = useRef(false);

  useEffect(() => {
    const touch = () => { last.current = Date.now(); };
    EVENTS.forEach((name) => window.addEventListener(name, touch, { passive: true }));
    const timer = setInterval(() => {
      const remaining = Math.max(0, IDLE_LIMIT - Math.floor((Date.now() - last.current) / 1000));
      setLeft(remaining);
      if (remaining === 0 && !fired.current) { fired.current = true; void onTimeout(); }
    }, 1000);
    return () => {
      clearInterval(timer);
      EVENTS.forEach((name) => window.removeEventListener(name, touch));
    };
  }, []);

  if (left > WARN_AT) return null;
  return <div className="idle-warning" role="alertdialog" aria-live="assertive" aria-label="Inactivity warning">
    <Clock3 size={18} aria-hidden="true" />
    <span>No activity detected. You will be signed out in <strong>{left} s</strong>.</span>
    <button type="button" className="primary" onClick={() => { last.current = Date.now(); setLeft(IDLE_LIMIT); }}>Stay signed in</button>
  </div>;
}
