export const CUSTOMER_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

/** Refreshing an access token must not restart the inactivity deadline. */
export function customerIdleSessionKey(session: { user: { id: string }; access_token: string }) {
  let identity = session.user.id;
  try {
    const encoded = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(encoded));
    if (typeof payload.session_id === 'string') identity += `:${payload.session_id}`;
  } catch { /* Older sessions still have a stable user identity. */ }
  return `hallo-customer-idle-v1:${identity}`;
}

type IdleOptions = {
  key: string;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  window: EventTarget;
  document: EventTarget;
  onExpire: () => void;
  now?: () => number;
  schedule?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  cancel?: (timer: ReturnType<typeof setTimeout>) => void;
};

/** Local browser inactivity, shared across tabs and preserved across reloads. */
export function startCustomerIdleSession(options: IdleOptions) {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? setTimeout;
  const cancel = options.cancel ?? clearTimeout;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let lastActivity = now();
  function read() {
    try {
      const value = options.storage.getItem(options.key);
      const timestamp = value === null ? NaN : Number(value);
      if (Number.isFinite(timestamp) && timestamp >= 0) lastActivity = Math.min(timestamp, now());
    } catch { /* Keep a working in-memory deadline when storage is unavailable. */ }
    return lastActivity;
  }
  function write() {
    try { options.storage.setItem(options.key, String(lastActivity)); } catch { /* Storage may be blocked. */ }
  }
  function check() {
    if (stopped) return false;
    if (timer !== undefined) cancel(timer);
    const remaining = CUSTOMER_IDLE_TIMEOUT_MS - (now() - read());
    if (remaining <= 0) {
      stopped = true;
      options.onExpire();
      return false;
    }
    timer = schedule(check, remaining);
    return true;
  }
  function activity(event: Event) {
    // A late touch after background suspension cannot revive an expired session.
    if (!event.isTrusted || !check()) return;
    lastActivity = now();
    write();
    check();
  }
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'touchmove'];
  read();
  write();
  events.forEach(event => options.window.addEventListener(event, activity, { passive: true }));
  options.window.addEventListener('focus', check);
  options.window.addEventListener('pageshow', check);
  options.window.addEventListener('storage', check);
  options.document.addEventListener('visibilitychange', check);
  check();
  return () => {
    stopped = true;
    if (timer !== undefined) cancel(timer);
    events.forEach(event => options.window.removeEventListener(event, activity));
    options.window.removeEventListener('focus', check);
    options.window.removeEventListener('pageshow', check);
    options.window.removeEventListener('storage', check);
    options.document.removeEventListener('visibilitychange', check);
  };
}
