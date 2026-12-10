// One-button input: keyboard, mouse, pen and touch all funnel into `onPress`.
// Pointer events cover iPad/Safari, and touchstart is kept as a fallback for
// very old WebKit.

const IGNORE_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Tab',
  'Escape',
  'F5',
  'F11',
  'F12',
  'ContextMenu',
]);

export function bindInput({
  onPress,
  onPause,
  onMute,
  onVolume,
  target = window,
  surface = null,
} = {}) {
  const el = surface || target;

  const keydown = (e) => {
    if (e.repeat) return;
    if (IGNORE_KEYS.has(e.key)) {
      if (e.key === 'Escape') onPause?.();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.toLowerCase() === 'm') {
      onMute?.();
      return;
    }
    if (e.key === 'ArrowUp') return onVolume?.(0.1);
    if (e.key === 'ArrowDown') return onVolume?.(-0.1);
    if (e.code === 'Space' || e.key === ' ') e.preventDefault();
    onPress?.({ source: 'key', key: e.key });
  };

  let pointerHandled = false;
  const pointerdown = (e) => {
    // Ignore clicks on DOM controls (buttons set data-ui).
    if (e.target && e.target.closest && e.target.closest('[data-ui]')) return;
    if (e.button !== undefined && e.button > 0) return;
    e.preventDefault?.();
    pointerHandled = true;
    onPress?.({ source: 'pointer', pointerType: e.pointerType || 'mouse' });
  };

  const touchstart = (e) => {
    if (pointerHandled) return; // pointerdown already fired
    if (e.target && e.target.closest && e.target.closest('[data-ui]')) return;
    e.preventDefault();
    onPress?.({ source: 'touch' });
  };

  const contextmenu = (e) => e.preventDefault();

  target.addEventListener('keydown', keydown);
  el.addEventListener('pointerdown', pointerdown, { passive: false });
  el.addEventListener('touchstart', touchstart, { passive: false });
  el.addEventListener('contextmenu', contextmenu);

  return {
    destroy() {
      target.removeEventListener('keydown', keydown);
      el.removeEventListener('pointerdown', pointerdown);
      el.removeEventListener('touchstart', touchstart);
      el.removeEventListener('contextmenu', contextmenu);
    },
  };
}

/** Simple localStorage settings store with in-memory fallback (private mode). */
export function createStore(key = 'icefire:settings') {
  let memory = null;
  const read = () => {
    if (memory) return memory;
    try {
      memory = JSON.parse(localStorage.getItem(key) || '{}');
    } catch (_) {
      memory = {};
    }
    return memory;
  };
  return {
    get(name, fallback) {
      const v = read()[name];
      return v === undefined ? fallback : v;
    },
    set(name, value) {
      const all = { ...read(), [name]: value };
      memory = all;
      try {
        localStorage.setItem(key, JSON.stringify(all));
      } catch (_) {
        /* ignore */
      }
    },
  };
}
