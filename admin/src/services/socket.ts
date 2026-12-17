import { io } from 'socket.io-client';
import { apiBase, demoMode } from './config';

type Listener = (data?: unknown) => void;
const events = new EventTarget();
type DemoEvent = { data: unknown; recipients?: string[] };

export function emitDemo(event: string, data: unknown, recipients?: string[]) {
  queueMicrotask(() => events.dispatchEvent(new CustomEvent<DemoEvent>(event, {
    detail: { data: structuredClone(data), recipients },
  })));
}

export function connectSocket(token: string) {
  if (!demoMode) {
    return io(import.meta.env.VITE_SOCKET_URL || new URL(apiBase, window.location.origin).origin, {
      auth: { token }, transports: ['websocket', 'polling'],
    });
  }

  const listeners = new Map<string, Set<Listener>>();
  const subscriptions: [string, EventListener][] = [];
  const userId = token.split(':')[1];
  let active = true;
  queueMicrotask(() => {
    if (active) listeners.get('connect')?.forEach((listener) => listener());
  });
  return {
    on(event: string, listener: Listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(listener);
      const handler: EventListener = (message) => {
        const { data, recipients } = (message as CustomEvent<DemoEvent>).detail;
        if (!recipients || recipients.includes(userId)) listener(data);
      };
      events.addEventListener(event, handler);
      subscriptions.push([event, handler]);
    },
    disconnect() {
      active = false;
      subscriptions.forEach(([event, handler]) => events.removeEventListener(event, handler));
      listeners.clear();
    },
  };
}
