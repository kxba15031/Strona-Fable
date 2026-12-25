/*
 * Wspólne dane w chmurze: jeden wiersz `shared_state` w Supabase dla całego domu.
 * Pamięć przeglądarki zostaje kopią roboczą – aplikacja działa też bez internetu,
 * a niewysłane zmiany wysyła po odzyskaniu połączenia. Zmiany z obu telefonów są
 * łączone (merge.js), więc jeden telefon nie nadpisuje wpisów drugiego.
 */
import { STORAGE_KEY } from '../../core/constants.js';
import { $, storage } from '../../core/dom.js';
import { commit, normalize, onChange, replaceState, state } from '../../core/store.js';
import { getClient, hasSavedSession, syncAvailable } from './client.js';
import { hideLogin, initLogin, showLogin } from './login.js';
import { merge, same } from './merge.js';

const TABLE = 'shared_state';
const ROW = 'home';
const DIRTY_KEY = `${STORAGE_KEY}-dirty`; // są zmiany, których nie ma jeszcze w chmurze
const BASE_KEY = `${STORAGE_KEY}-base`; // ostatnia wersja wspólna dla telefonu i chmury
const PUSH_DELAY = 800;
const RETRY_DELAY = 10000;
const MAX_ATTEMPTS = 5;

let client = null;
let channel = null;
let syncTimer = 0;
let running = null;
let repeat = false;
let signedIn = false;

const isDirty = () => storage.get(DIRTY_KEY, '') === '1';
const setDirty = (on) => storage.set(DIRTY_KEY, on ? '1' : '');
const readBase = () => { try { return JSON.parse(storage.get(BASE_KEY, 'null')); } catch (_) { return null; } };
const saveBase = (data) => storage.set(BASE_KEY, data ? JSON.stringify(data) : '');
const time = () => new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });

const status = (text) => { $('syncNote').textContent = text; };

/** Błąd uprawnień bazy = ten mail nie jest na liście domowników (tabela `members`). */
const isDenied = (error) => error && (error.code === '42501' || /row-level security|permission denied/i.test(error.message));

async function pull() {
  const { data, error } = await client.from(TABLE).select('data, updated_at').eq('id', ROW).maybeSingle();
  if (error) throw error;
  return data;
}

/** Zapisuje dane, o ile nikt nie zmienił wiersza od odczytu `row`. Zwraca, czy się udało. */
async function write(data, row) {
  const values = { data, updated_at: new Date().toISOString() };
  if (!row) {
    const { error } = await client.from(TABLE).insert({ id: ROW, ...values });
    if (error && error.code === '23505') return false; // drugi telefon założył wiersz pierwszy
    if (error) throw error;
    return true;
  }
  const { data: updated, error } = await client.from(TABLE).update(values)
    .eq('id', ROW).eq('updated_at', row.updated_at).select('id');
  if (error) throw error;
  return updated.length > 0;
}

/** Łączy lokalne dane z danymi z chmury. Telefon bez własnych zmian przyjmuje dane z chmury. */
function combine(row) {
  const local = normalize(state);
  if (!row) return local;
  const remote = normalize(row.data);
  return isDirty() ? normalize(merge(normalize(readBase()), local, remote)) : remote;
}

async function syncOnce() {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const row = await pull();
    if (!signedIn) return;
    const merged = combine(row);
    if (!same(merged, normalize(state))) {
      replaceState(merged);
      commit({ replaced: true, remote: true });
    }
    if ((row && same(merged, row.data)) || await write(merged, row)) {
      if (!signedIn) return;
      saveBase(merged);
      setDirty(!same(merged, normalize(state))); // zmiany zrobione w trakcie wysyłania
      if (isDirty()) repeat = true;
      return;
    }
  }
  throw new Error('conflict');
}

/** Uzgadnia dane z chmurą. Naraz działa jedno uzgadnianie; kolejne prośby czekają na swoją kolej. */
function syncNow() {
  clearTimeout(syncTimer);
  if (running) { repeat = true; return running; }
  running = (async () => {
    do {
      repeat = false;
      await syncOnce();
    } while (repeat && signedIn);
  })().finally(() => { running = null; });
  return running;
}

async function sync() {
  if (!signedIn) return;
  if (!navigator.onLine) {
    if (isDirty()) status('Brak internetu – zmiany wyślę po połączeniu.');
    return;
  }
  try {
    await syncNow();
    if (signedIn) status(`Zsynchronizowano o ${time()}.`);
  } catch (error) {
    if (!signedIn) return;
    if (isDenied(error)) { lockOut(); return; }
    if (!isDirty()) { status('Brak połączenia z chmurą – pracujesz na kopii z telefonu.'); return; }
    status('Nie udało się zapisać – ponawiam za chwilę.');
    scheduleSync(RETRY_DELAY);
  }
}

function scheduleSync(delay = PUSH_DELAY) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, delay);
}

/** Powiadomienie o zmianie to tylko sygnał; dane zawsze pobieramy świeże z bazy. */
function startRealtime() {
  stopRealtime();
  channel = client.channel('grosik-home')
    .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: `id=eq.${ROW}` }, sync)
    .subscribe((event) => { if (event === 'SUBSCRIBED') sync(); });
}

function stopRealtime() {
  if (channel && client) client.removeChannel(channel);
  channel = null;
}

/** Wylogowuje tylko ten telefon – konto jest wspólne, więc drugi ma zostać zalogowany. */
const leave = () => client.auth.signOut({ scope: 'local' }).catch(() => {});

async function lockOut() {
  await leave();
  showLogin('Ten adres nie ma dostępu do wspólnych danych.');
}

function showAccount(session) {
  $('accountEmail').textContent = session.user.email;
  $('accountBox').hidden = false;
}

async function signOut() {
  if (isDirty()) await sync(); // wyślij to, co jeszcze czeka
  if (isDirty()) { status('Masz niewysłane zmiany – połącz się z internetem przed wylogowaniem.'); return; }
  await leave();
  stop();
  saveBase(null);
  replaceState(null);
  commit({ replaced: true, remote: true });
  $('accountBox').hidden = true;
  status('');
  showLogin('Wylogowano.');
}

function stop() {
  signedIn = false;
  clearTimeout(syncTimer);
  stopRealtime();
}

function onSession(session) {
  if (!session) {
    // Bez internetu nie da się odnowić sesji, ale nadal jest zapisana – aplikacja działa na kopii.
    if (hasSavedSession()) { status('Brak połączenia z chmurą – pracujesz na kopii z telefonu.'); return; }
    stop();
    showLogin();
    return;
  }
  hideLogin();
  showAccount(session);
  if (signedIn) return;
  signedIn = true;
  sync();
  startRealtime();
}

/** Łączy się z bazą. Po nieudanej próbie można wywołać ponownie. */
async function connect() {
  if (client) return client;
  const connected = await getClient();
  if (!client) {
    client = connected;
    client.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session), 0));
  }
  return client;
}

function resume() {
  if (client) sync();
  else connect().catch(() => status('Nie udało się połączyć z chmurą – pracujesz na kopii z telefonu.'));
}

export function initSync() {
  if (!syncAvailable()) return;
  $('syncBox').hidden = false;
  $('footerNote').textContent = 'Dane są wspólne dla domowników i zapisują się w chmurze. Na telefonie zostaje kopia do pracy bez internetu. „Wyczyść dane” usuwa je wszystkim.';
  initLogin(connect);
  if (!hasSavedSession()) showLogin();

  onChange((info) => {
    if (info.remote) return;
    setDirty(true);
    if (signedIn) scheduleSync();
  });
  $('signOutBtn').addEventListener('click', signOut);
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resume(); });
  resume();
}
