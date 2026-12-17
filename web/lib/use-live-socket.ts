'use client';

import { io, type Socket } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';
import { getSocketTokenAction } from './chat-actions';

export type LiveStatus = 'connecting' | 'online' | 'offline' | 'expired';

/**
 * Conexión en vivo al mismo socket del chat (cada vecino escucha su propia sala).
 * Token de 2 minutos en cada (re)conexión; el de sesión no sale de la cookie httpOnly.
 * `handlers` puede cambiar en cada render: se usa siempre la versión más reciente.
 */
export function useLiveSocket(apiOrigin: string, handlers: Record<string, (payload: never) => void>, onReconnect?: () => void) {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const reconnectRef = useRef(onReconnect);
  reconnectRef.current = onReconnect;
  const events = Object.keys(handlers).sort().join('|');

  useEffect(() => {
    let sessionMissing = false;
    let first = true;
    const socket: Socket = io(`${apiOrigin}/chat`, {
      forceNew: true,
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnectionDelayMax: 10_000,
      auth: (cb) => {
        getSocketTokenAction()
          .then((token) => {
            sessionMissing = !token;
            cb({ token: token ?? '' });
          })
          .catch(() => cb({ token: '' }));
      },
    });
    socket.on('connect', () => {
      setStatus('online');
      // Lo que pasó mientras no había conexión se vuelve a pedir.
      if (!first) reconnectRef.current?.();
      first = false;
    });
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('connect_error', () => {
      setStatus(sessionMissing ? 'expired' : 'offline');
      if (!socket.active && !sessionMissing) setTimeout(() => socket.connect(), 3000);
    });
    for (const ev of events.split('|').filter(Boolean)) {
      socket.on(ev, (payload: unknown) => handlersRef.current[ev]?.(payload as never));
    }
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [apiOrigin, events]);

  return status;
}
