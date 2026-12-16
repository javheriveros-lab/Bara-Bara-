// CLABE interbancaria (18 dígitos): banco (3) + plaza (3) + cuenta (11) + dígito verificador (1).
// Copia en backend/src/common/validation/clabe.ts: mantenlas iguales.

const WEIGHTS = [3, 7, 1];

/** Quita espacios y guiones, como suele copiarse de la app del banco. */
export const normalizeClabe = (value: string) => value.replace(/[\s-]/g, '');

/** 18 dígitos y dígito verificador correcto (algoritmo de Banxico). */
export function isValidClabe(value: string): boolean {
  const clabe = normalizeClabe(value);
  if (!/^\d{18}$/.test(clabe)) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (Number(clabe[i]) * WEIGHTS[i % 3]) % 10;
  return (10 - (sum % 10)) % 10 === Number(clabe[17]);
}

const BANKS: Record<string, string> = {
  '002': 'Banamex',
  '012': 'BBVA',
  '014': 'Santander',
  '021': 'HSBC',
  '030': 'Banbajío',
  '036': 'Inbursa',
  '044': 'Scotiabank',
  '058': 'Banregio',
  '072': 'Banorte',
  '127': 'Banco Azteca',
  '137': 'BanCoppel',
  '646': 'STP',
  '638': 'Nu México',
  '722': 'Mercado Pago',
  '728': 'Spin by OXXO',
};

/** Banco según los 3 primeros dígitos; null si no está en la lista. */
export const bankFromClabe = (value: string): string | null => BANKS[normalizeClabe(value).slice(0, 3)] ?? null;

/** Para mostrar: 012 180 01234567890 1. */
export function formatClabe(value: string): string {
  const c = normalizeClabe(value);
  return `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6, 17)} ${c.slice(17)}`;
}
