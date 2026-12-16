import type { SelfUser } from '@bara/shared';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { apiFetch } from './api';
import { isTokenExpired, SESSION_COOKIE, tokenExpiry } from './session-token';

/** Solo en Server Actions / Route Handlers (Next no permite escribir cookies al renderizar). */
export async function setSessionCookie(token: string) {
  const exp = tokenExpiry(token);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: exp ? new Date(exp * 1000) : undefined,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSessionToken(): Promise<string | undefined> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token && !isTokenExpired(token) ? token : undefined;
}

/** Consulta de la sesión al backend, una vez por request. null = no hay token. */
const loadSelf = cache(async () => {
  const token = await getSessionToken();
  if (!token) return null;
  return apiFetch<SelfUser | null>('/users/me', { token });
});

/** Vecino con sesión, validado por el backend. null si no hay sesión o la API no responde (p. ej. el header). */
export const getCurrentUser = cache(async (): Promise<SelfUser | null> => {
  const res = await loadSelf();
  return res?.ok ? res.data : null;
});

/**
 * Para páginas que exigen sesión. Sin sesión, o con una sesión que el backend rechaza (vencida,
 * cuenta suspendida), lleva a "Entrar". Si la API no responde lanza un error: la pantalla de
 * "sin señal" reintenta, en vez de mandar a entrar a alguien que sí tiene sesión.
 */
export async function requireUser(next: string): Promise<SelfUser> {
  const res = await loadSelf();
  const login = `/entrar?next=${encodeURIComponent(next)}`;
  if (!res) redirect(login);
  if (res.ok && res.data) return res.data;
  if (res.ok || res.status === 401 || res.status === 403) redirect(login);
  throw new Error(`No pudimos verificar tu sesión (${res.status})`);
}

/**
 * IP del vecino según el proxy más cercano (última entrada de X-Forwarded-For).
 * Las primeras entradas las puede escribir el propio cliente, así que no se usan.
 */
export async function getClientIp(): Promise<string | undefined> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean);
  return forwarded?.at(-1) ?? h.get('x-real-ip') ?? undefined;
}
