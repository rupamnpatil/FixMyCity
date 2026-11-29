import axios, { AxiosError, type AxiosAdapter } from 'axios';
import { clearSessionStorage, demoMode, sessionKeys, sessionStore } from './config';

const demoAdapter: AxiosAdapter | undefined = import.meta.env.MODE === 'demo' ? async (config) => {
  const { demoRequest, DemoError } = await import('./demo');
  const uri = axios.getUri(config);
  const url = new URL(uri, 'https://demo.fixmycity.example');
  const body = config.data instanceof FormData ? Object.fromEntries(config.data)
    : typeof config.data === 'string' ? JSON.parse(config.data)
    : config.data || {};
  try {
    if (config.signal?.aborted) throw new AxiosError('Cancelled', AxiosError.ERR_CANCELED, config);
    const data = await demoRequest(config.method || 'get', url, body, sessionStore().getItem(sessionKeys.token) || '');
    return { data, status: 200, statusText: 'OK', headers: {}, config };
  } catch (error) {
    if (!(error instanceof DemoError)) throw error;
    throw new AxiosError(error.message, AxiosError.ERR_BAD_REQUEST, config, undefined, {
      data: { success: false, message: error.message },
      status: error.status, statusText: error.message, headers: {}, config,
    });
  }
} : undefined;

const client = axios.create({
  baseURL: demoMode ? '/api' : import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  timeout: 30000,
  ...(demoMode ? { adapter: demoAdapter } : {}),
});

client.interceptors.request.use((config) => {
  const token = sessionStore().getItem(sessionKeys.token);
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});

client.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const accountConfirmation = error.config?.url === '/users/me' && error.config.method === 'delete'
      || error.config?.url === '/users/me/password';
    const token = sessionStore().getItem(sessionKeys.token);
    if (error.response?.status === 401 && !accountConfirmation && token &&
      error.config?.headers.get('Authorization') === 'Bearer ' + token && !error.config.url?.startsWith('/auth/login')) {
      clearSessionStorage();
      if (/^\/admin(\/|$)/.test(window.location.pathname)) window.location.assign('/login/staff');
      else if (/^\/app(\/|$)/.test(window.location.pathname)) window.location.assign('/login');
    }
    return Promise.reject(error);
  },
);

export default client;
