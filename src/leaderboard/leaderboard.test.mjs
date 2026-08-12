/**
 * Self-test for the leaderboard subsystem. Runs under plain Node with an
 * injected in-memory storage stub, so no browser is required:
 *
 *   node --test src/leaderboard/leaderboard.test.mjs
 *
 * Covers: add/list/clear, score-descending order + Top-N truncation, empty
 * board, corrupted-data degradation, injected-storage isolation, and
 * defensive name/score sanitisation (trim, blank -> default, over-length
 * truncation, non-finite/negative score clamping).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Leaderboard, createLeaderboard, DEFAULT_NAME } from './index.js';

/* --------------------------------------------------------------- stub -- */

/** Minimal in-memory Storage stub (getItem/setItem/removeItem). */
class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

/** A storage whose stored payload is invalid JSON. */
class CorruptStorage {
  getItem() {
    return '{ this is not valid json ]]';
  }
  setItem() {}
  removeItem() {}
}

/** A storage that throws on every access (simulates disabled localStorage). */
class ThrowingStorage {
  getItem() {
    throw new Error('SecurityError: storage disabled');
  }
  setItem() {
    throw new Error('QuotaExceededError');
  }
  removeItem() {
    throw new Error('SecurityError: storage disabled');
  }
}

function newBoard(extra = {}) {
  return new Leaderboard({ storage: new MemoryStorage(), ...extra });
}

/* --------------------------------------------------------------- tests -- */

test('empty board lists nothing', () => {
  const board = newBoard();
  assert.deepEqual(board.list(), []);
});

test('add stores name/score/timestamp and list returns it', () => {
  const board = newBoard({ now: () => 1234 });
  const record = board.add({ name: 'Ada', score: 42 });
  assert.equal(record.name, 'Ada');
  assert.equal(record.score, 42);
  assert.equal(record.timestamp, 1234);

  const list = board.list();
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], { name: 'Ada', score: 42, timestamp: 1234 });
});

test('list returns scores in descending order', () => {
  const board = newBoard();
  board.add({ name: 'low', score: 10 });
  board.add({ name: 'high', score: 90 });
  board.add({ name: 'mid', score: 50 });
  assert.deepEqual(
    board.list().map((e) => e.score),
    [90, 50, 10],
  );
});

test('ties are broken by earlier timestamp (first achieved ranks higher)', () => {
  let t = 0;
  const board = newBoard({ now: () => (t += 1) });
  board.add({ name: 'first', score: 50 }); // ts 1
  board.add({ name: 'second', score: 50 }); // ts 2
  assert.deepEqual(
    board.list().map((e) => e.name),
    ['first', 'second'],
  );
});

test('list truncates to top N (default 10)', () => {
  const board = newBoard();
  for (let i = 1; i <= 15; i += 1) board.add({ name: `p${i}`, score: i });
  const list = board.list();
  assert.equal(list.length, 10);
  assert.equal(list[0].score, 15);
  assert.equal(list[9].score, 6);
});

test('list(n) honours an explicit smaller N', () => {
  const board = newBoard();
  for (let i = 1; i <= 5; i += 1) board.add({ name: `p${i}`, score: i });
  assert.equal(board.list(3).length, 3);
  assert.deepEqual(
    board.list(3).map((e) => e.score),
    [5, 4, 3],
  );
});

test('storage is capped at the configured limit', () => {
  const storage = new MemoryStorage();
  const board = new Leaderboard({ storage });
  for (let i = 1; i <= 20; i += 1) board.add({ name: `p${i}`, score: i });
  const persisted = JSON.parse(storage.getItem('easygame.leaderboard'));
  assert.equal(persisted.length, 10);
});

test('name is trimmed', () => {
  const board = newBoard();
  const rec = board.add({ name: '   Bob   ', score: 5 });
  assert.equal(rec.name, 'Bob');
});

test('blank name degrades to the default (Anonymous)', () => {
  const board = newBoard();
  assert.equal(board.add({ name: '   ', score: 1 }).name, DEFAULT_NAME);
  assert.equal(board.add({ name: '', score: 1 }).name, DEFAULT_NAME);
  assert.equal(board.add({ score: 1 }).name, DEFAULT_NAME); // missing name
  assert.equal(board.add({ name: 42, score: 1 }).name, DEFAULT_NAME); // non-string
});

test('over-long name is truncated to 12 characters', () => {
  const board = newBoard();
  const rec = board.add({ name: 'ThisNameIsWayTooLong', score: 1 });
  assert.equal(rec.name, 'ThisNameIsWa');
  assert.equal(rec.name.length, 12);
});

test('non-finite or negative score is clamped to 0', () => {
  const board = newBoard();
  assert.equal(board.add({ name: 'a', score: -5 }).score, 0);
  assert.equal(board.add({ name: 'b', score: Infinity }).score, 0);
  assert.equal(board.add({ name: 'c', score: NaN }).score, 0);
  assert.equal(board.add({ name: 'd', score: '99' }).score, 0); // non-number
  assert.equal(board.add({ name: 'e' }).score, 0); // missing score
});

test('add() with no argument is safe and uses defaults', () => {
  const board = newBoard();
  const rec = board.add();
  assert.equal(rec.name, DEFAULT_NAME);
  assert.equal(rec.score, 0);
});

test('clear empties the board and the underlying storage', () => {
  const storage = new MemoryStorage();
  const board = new Leaderboard({ storage });
  board.add({ name: 'x', score: 10 });
  board.clear();
  assert.deepEqual(board.list(), []);
  assert.equal(storage.getItem('easygame.leaderboard'), null);
});

test('records persist across instances sharing the same storage', () => {
  const storage = new MemoryStorage();
  const a = new Leaderboard({ storage });
  a.add({ name: 'Ada', score: 77 });

  const b = new Leaderboard({ storage });
  assert.deepEqual(
    b.list().map((e) => ({ name: e.name, score: e.score })),
    [{ name: 'Ada', score: 77 }],
  );
});

test('injected storages are isolated from one another', () => {
  const a = new Leaderboard({ storage: new MemoryStorage() });
  const b = new Leaderboard({ storage: new MemoryStorage() });
  a.add({ name: 'A', score: 10 });
  b.add({ name: 'B', score: 20 });
  assert.deepEqual(
    a.list().map((e) => e.name),
    ['A'],
  );
  assert.deepEqual(
    b.list().map((e) => e.name),
    ['B'],
  );
});

test('corrupted stored data degrades to an empty board without throwing', () => {
  const board = new Leaderboard({ storage: new CorruptStorage() });
  assert.doesNotThrow(() => board.list());
  assert.deepEqual(board.list(), []);
  // adding on top of corrupt data still works and does not throw
  assert.doesNotThrow(() => board.add({ name: 'x', score: 1 }));
});

test('missing / null storage degrades gracefully', () => {
  const board = new Leaderboard({ storage: null });
  assert.doesNotThrow(() => {
    board.add({ name: 'x', score: 1 });
    board.list();
    board.clear();
  });
  assert.deepEqual(board.list(), []);
});

test('a throwing storage never propagates errors', () => {
  const board = new Leaderboard({ storage: new ThrowingStorage() });
  assert.doesNotThrow(() => {
    board.add({ name: 'x', score: 1 });
    board.list();
    board.clear();
  });
  assert.deepEqual(board.list(), []);
});

test('non-array persisted payload degrades to empty', () => {
  const storage = new MemoryStorage();
  storage.setItem('easygame.leaderboard', JSON.stringify({ not: 'an array' }));
  const board = new Leaderboard({ storage });
  assert.deepEqual(board.list(), []);
});

test('malformed entries in stored array are sanitised on read', () => {
  const storage = new MemoryStorage();
  storage.setItem(
    'easygame.leaderboard',
    JSON.stringify([
      null,
      'garbage',
      { name: '  Neo  ', score: -3 },
      { name: 'ValidLongNameXYZ', score: 100 },
    ]),
  );
  const board = new Leaderboard({ storage });
  const list = board.list();
  assert.equal(list.length, 2); // null + string filtered out
  assert.equal(list[0].name, 'ValidLongNam'); // truncated to 12
  assert.equal(list[0].score, 100);
  assert.equal(list[1].name, 'Neo'); // trimmed
  assert.equal(list[1].score, 0); // negative clamped
});

test('createLeaderboard factory yields a working Leaderboard', () => {
  const board = createLeaderboard({ storage: new MemoryStorage() });
  assert.ok(board instanceof Leaderboard);
  board.add({ name: 'F', score: 5 });
  assert.equal(board.list().length, 1);
});
