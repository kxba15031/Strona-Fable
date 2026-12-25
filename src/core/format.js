/* Formatowanie kwot i dat oraz drobne pomocnicze funkcje na danych. */

const PLN = { style: 'currency', currency: 'PLN' };
const exact = new Intl.NumberFormat('pl-PL', PLN);
const rounded = new Intl.NumberFormat('pl-PL', { ...PLN, maximumFractionDigits: 0 });

/** Kwota z groszami, np. „12,50 zł”. */
export const zlExact = (n) => exact.format(n);
/** Kwota zaokrąglona do złotych, np. „13 zł” (`|| 0` usuwa minus z „-0 zł”). */
export const zl = (n) => rounded.format(Math.round(n) || 0);
/** Zaokrągla do groszy – usuwa błędy dodawania ułamków (0,1 + 0,2). */
export const toCents = (n) => Math.round(n * 100) / 100;
/** Liczba do pola formularza: „12,5”, a dla zera pusty tekst. */
export const amountText = (n) => (n ? String(toCents(n)).replace('.', ',') : '');
/** Cena z dwoma miejscami po przecinku: „4,20”. */
export const priceText = (n) => n.toFixed(2).replace('.', ',');

/** Kwota z pola tekstowego; rozumie też zapis z separatorem tysięcy: „1.200,50” i „1,200.50”. */
export function parseAmount(text) {
  const compact = String(text).replace(/\s/g, '');
  const decimal = Math.max(compact.lastIndexOf(','), compact.lastIndexOf('.'));
  const n = parseFloat(decimal < 0 ? compact : `${compact.slice(0, decimal).replace(/[.,]/g, '')}.${compact.slice(decimal + 1)}`);
  return Number.isFinite(n) && n > 0 ? toCents(n) : 0;
}

/** Dzień miesiąca 1–31 albo 0, gdy wartość jest spoza zakresu. */
export function clampDay(value) {
  const n = Math.round(Number(value));
  return n >= 1 && n <= 31 ? n : 0;
}

export function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10;
  const h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}
export const daysText = (n) => `${n} ${plural(n, 'dzień', 'dni', 'dni')}`;
export const productsText = (n) => `${n} ${plural(n, 'produkt', 'produkty', 'produktów')}`;

/** Data w zapisie RRRR-MM-DD (czas lokalny). */
export const toIso = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const isoToday = () => toIso(new Date());
export const thisMonth = () => isoToday().slice(0, 7);
export const isIsoMonth = (v) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
/** Istniejąca data (odrzuca np. 31 lutego). */
export const isIsoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && toIso(new Date(`${v}T12:00`)) === v;
export const shortDate = (iso) => `${Number(iso.slice(8, 10))}.${iso.slice(5, 7)}`;
/** Pierwszy dzień miesiąca zapisanego jako RRRR-MM. */
export const monthStart = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1);
export const monthLabel = (ym) => monthStart(ym).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
export const daysInMonth = (date = new Date()) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();

export const inMonth = (list, ym) => list.filter((x) => x.date.slice(0, 7) === ym);
export const sum = (list) => toCents(list.reduce((total, x) => total + x.amount, 0));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Tekst bez wielkich liter i polskich znaków – do porównywania nazw. */
export const plain = (text) => String(text).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '');
