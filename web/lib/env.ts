// Variables de entorno del servidor de Next. En desarrollo hay valores locales por defecto.
// En producción, si falta una, el error salta al usarla (en la petición), no al importar este
// archivo: así el build no depende de ellas y el mensaje dice exactamente cuál falta.

const isProd = process.env.NODE_ENV === 'production';

function clean(value: string | undefined): string | undefined {
  return value?.trim().replace(/\/+$/, '') || undefined;
}

function required(name: string, value: string | undefined, devDefault: string): string {
  const v = clean(value);
  if (v) return v;
  if (isProd) throw new Error(`Falta la variable de entorno ${name}. Configúrala en Vercel (ver DEPLOY.md).`);
  return devDefault;
}

/** API para el servidor de Next, con /api (ej. https://api.barabara.mx/api). */
export function apiUrl(): string {
  return required('API_URL', process.env.API_URL, 'http://localhost:4000/api');
}

/** Origen público de la API sin /api, para el socket del chat (ej. https://api.barabara.mx). */
export function publicApiOrigin(): string {
  return required('NEXT_PUBLIC_API_URL', process.env.NEXT_PUBLIC_API_URL, 'http://localhost:4000');
}

/**
 * URL pública del sitio (ej. https://barabara.mx): Open Graph, sitemap y robots.
 * Sin SITE_URL, en Vercel se usa el dominio de producción del proyecto, que Vercel define solo.
 */
export const SITE_URL =
  clean(process.env.SITE_URL) ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ??
  'http://localhost:3000';
