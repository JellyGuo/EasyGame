/**
 * Self-contained local leaderboard subsystem.
 *
 * Pure data layer: it knows nothing about the game, engine, DOM or UI. It
 * persists a Top-N score board through an injectable `storage` object (a
 * `Storage`-shaped API with getItem/setItem/removeItem). In the browser the
 * default is `window.localStorage`; under Node you inject an in-memory stub,
 * so the whole thing is testable without a browser.
 *
 *   import { Leaderboard } from './Leaderboard.js';
 *
 *   const board = new Leaderboard();                 // uses window.localStorage
 *   board.add({ name: 'Ada', score: 42 });
 *   board.list();                                    // Top-10, score desc
 *   board.clear();
 *
 * Robustness contract:
 *   - Missing / unavailable storage, or corrupted JSON, degrade to an empty
 *     board and NEVER throw.
 *   - `add` sanitises input defensively (see below).
 */

/** localStorage key under which the board is persisted. */
export const STORAGE_KEY = 'easygame.leaderboard';

/** Default number of entries returned by `list()` and kept in storage. */
export const DEFAULT_LIMIT = 10;

/** Fallback display name used when a submitted name is blank. */
export const DEFAULT_NAME = 'Anonymous';

/** Names longer than this are truncated. */
export const MAX_NAME_LENGTH = 12;

/**
 * Best-effort resolution of the browser's localStorage. Wrapped in try/catch
 * because touching `window.localStorage` can throw (e.g. disabled cookies,
 * sandboxed iframes, privacy mode).
 * @returns {Storage | undefined}
 */
function resolveDefaultStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    /* storage access denied — fall through to undefined */
  }
  return undefined;
}

export class Leaderboard {
  /**
   * @param {object} [options]
   * @param {Storage} [options.storage]  Injectable storage (defaults to window.localStorage).
   * @param {string}  [options.key]      Storage key. Defaults to STORAGE_KEY.
   * @param {number}  [options.limit]    Max entries kept & returned. Defaults to 10.
   * @param {string}  [options.defaultName]    Name used for blank input. Defaults to 'Anonymous'.
   * @param {number}  [options.maxNameLength]  Name truncation length. Defaults to 12.
   * @param {() => number} [options.now] Timestamp source (injectable for tests).
   */
  constructor(options = {}) {
    const {
      storage,
      key = STORAGE_KEY,
      limit = DEFAULT_LIMIT,
      defaultName = DEFAULT_NAME,
      maxNameLength = MAX_NAME_LENGTH,
      now = () => Date.now(),
    } = options;

    this.key = key;
    this.limit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_LIMIT;
    this.defaultName = defaultName;
    this.maxNameLength =
      Number.isFinite(maxNameLength) && maxNameLength > 0
        ? Math.floor(maxNameLength)
        : MAX_NAME_LENGTH;
    // `storage` explicitly passed (even as null) disables the default lookup.
    this._storage = 'storage' in options ? storage : resolveDefaultStorage();
    this._now = typeof now === 'function' ? now : () => Date.now();
  }

  /**
   * Add a score. Input is sanitised defensively:
   *   - name: trimmed; blank -> defaultName; truncated to maxNameLength.
   *   - score: non-finite or negative -> clamped to 0.
   * Entries are kept sorted (score desc) and capped at `limit`.
   * @param {{ name?: string, score?: number }} [entry]
   * @returns {{ name: string, score: number, timestamp: number }} the stored record.
   */
  add({ name, score } = {}) {
    const record = {
      name: this._sanitizeName(name),
      score: this._sanitizeScore(score),
      timestamp: this._timestamp(),
    };
    const next = sortEntries([...this._read(), record]).slice(0, this.limit);
    this._write(next);
    return record;
  }

  /**
   * Return the top `n` entries sorted by score descending (ties broken by
   * earlier timestamp). Returns fresh copies; mutating them does not affect
   * the board.
   * @param {number} [n=this.limit]
   * @returns {Array<{ name: string, score: number, timestamp: number }>}
   */
  list(n = this.limit) {
    const count = Number.isFinite(n) && n >= 0 ? Math.floor(n) : this.limit;
    return sortEntries(this._read())
      .slice(0, count)
      .map((e) => ({ ...e }));
  }

  /** Remove all entries and clear the persisted value. Never throws. */
  clear() {
    const storage = this._storage;
    if (!storage) return;
    try {
      storage.removeItem(this.key);
    } catch {
      /* ignore storage failures */
    }
  }

  /* ----------------------------------------------------------- internals -- */

  _sanitizeName(raw) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (name === '') return this.defaultName;
    return name.length > this.maxNameLength ? name.slice(0, this.maxNameLength) : name;
  }

  _sanitizeScore(raw) {
    return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  }

  _timestamp() {
    const t = this._now();
    return Number.isFinite(t) ? t : Date.now();
  }

  /**
   * Read + normalise the persisted board. Any problem (no storage, missing
   * value, invalid JSON, non-array payload, malformed entries) degrades to an
   * empty array without throwing.
   * @returns {Array<{ name: string, score: number, timestamp: number }>}
   */
  _read() {
    const storage = this._storage;
    if (!storage) return [];
    let raw;
    try {
      raw = storage.getItem(this.key);
    } catch {
      return [];
    }
    if (raw == null) return [];
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e === 'object')
      .map((e) => ({
        name: this._sanitizeName(e.name),
        score: this._sanitizeScore(e.score),
        timestamp: Number.isFinite(e.timestamp) ? e.timestamp : 0,
      }));
  }

  /**
   * Persist the board. Never throws (quota / disabled storage are swallowed).
   * @param {Array} list
   * @returns {boolean} whether the write succeeded.
   */
  _write(list) {
    const storage = this._storage;
    if (!storage) return false;
    try {
      storage.setItem(this.key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Sort by score descending; ties broken by earlier timestamp (first achieved
 * ranks higher). Returns a new array; the input is not mutated.
 * @param {Array<{ score: number, timestamp: number }>} list
 */
function sortEntries(list) {
  return [...list].sort((a, b) => b.score - a.score || a.timestamp - b.timestamp);
}

export default Leaderboard;
