/*
 * Łączenie zmian z dwóch telefonów. Porównuje oba stany z ostatnią wspólną wersją (`base`),
 * więc zostają zmiany z obu stron; przy zmianie tego samego pola wygrywa ten telefon.
 */

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Zapis niezależny od kolejności pól – baza (jsonb) zwraca je w innej kolejności niż aplikacja. */
export const canonical = (value) => JSON.stringify(value, (_, v) =>
  (isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

export const same = (a, b) => canonical(a) === canonical(b);

/** Wpisy rozpoznajemy po `id`, miesiące historii po `month`, a proste wartości po nich samych. */
const keyOfItem = (item) => (isObject(item) ? item.id || item.month : item);
const indexed = (list) => new Map((list || []).map((item) => [keyOfItem(item), item]));

function mergeLists(base, local, remote) {
  const [b, l, r] = [base, local, remote].map(indexed);
  const added = [...r.keys()].filter((key) => !l.has(key));
  return [...added, ...l.keys()]
    .map((key) => mergeValue(b.get(key), l.get(key), r.get(key), key))
    .filter((item) => item !== undefined);
}

/** `undefined` oznacza brak pola lub wpisu, czyli też jego usunięcie. */
function mergeValue(base, local, remote, key) {
  if (same(local, remote) || same(remote, base)) return local;
  if (same(local, base)) return remote;
  // Usunięcie na jednym telefonie nie kasuje poprawki zrobionej w tym czasie na drugim.
  if (local === undefined) return remote;
  if (remote === undefined) return local;
  if (isObject(local) && isObject(remote)) return merge(isObject(base) ? base : {}, local, remote);
  // Listy par (składniki przepisu) traktujemy jako całość.
  if (Array.isArray(local) && Array.isArray(remote) && !local.some(Array.isArray)) return mergeLists(base, local, remote);
  // Wpłaty na ten sam cel z obu telefonów się sumują.
  if (key === 'saved' && typeof base === 'number') return Math.max(0, Math.round((local + remote - base) * 100) / 100);
  return local;
}

export function merge(base, local, remote) {
  const result = {};
  new Set([...Object.keys(local), ...Object.keys(remote)]).forEach((key) => {
    const value = mergeValue(base[key], local[key], remote[key], key);
    if (value !== undefined) result[key] = value;
  });
  return result;
}
