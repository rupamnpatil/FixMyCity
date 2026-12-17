export const demoMode = import.meta.env.MODE === 'demo' && import.meta.env.VITE_DEMO_MODE === 'true';
export const apiBase = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5000/api' : '/api');
const configuredSupportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim() || '';
export const supportEmail = /^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(configuredSupportEmail) ? configuredSupportEmail : '';
export const sessionKeys = demoMode
  ? { token: 'fixmycity.demo.token', user: 'fixmycity.demo.user' }
  : { token: 'token', user: 'user' };
export const sessionStore = () =>
  demoMode || window.sessionStorage.getItem(sessionKeys.token) ? window.sessionStorage : window.localStorage;

export function clearSessionStorage(store?: Storage) {
  const stores = store ? [store] : demoMode ? [window.sessionStorage] : [window.sessionStorage, window.localStorage];
  for (const storage of stores) {
    storage.removeItem(sessionKeys.token);
    storage.removeItem(sessionKeys.user);
  }
}

export function writeSessionStorage(token: string, userJson: string, remember: boolean) {
  clearSessionStorage();
  const store = remember && !demoMode ? window.localStorage : window.sessionStorage;
  store.setItem(sessionKeys.token, token);
  store.setItem(sessionKeys.user, userJson);
}
