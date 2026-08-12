// 排行榜数据层自测（Node，无需浏览器）：node --test
//
// 覆盖任务 #2 全部验收点：
//  1) getTop/qualifies/submit/clear 接口存在且行为正确；
//  2) submit 按分数降序插入、裁剪到 Top-N、返回 1-based 名次（未入榜返回 null）；
//  3) 并列同分的插入位置与名次；
//  4) qualifies 边界（榜未满/已满、并列最低、非法分数）；
//  5) 记录持久化到注入的 storage 且可跨实例读回；
//  6) storage 缺失（null）/ 数据损坏 / 读写抛错时降级为内存数组且不抛异常。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createLeaderboard, Leaderboard, DEFAULT_KEY, DEFAULT_LIMIT } from '../src/leaderboard/index.js';

/** 内存版 Storage 桩，行为对齐 Web Storage 的 getItem/setItem/removeItem。 */
function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    // 测试辅助：直接窥视底层。
    _map: map,
  };
}

/** 单调递增时钟，保证 ts 可预测。 */
function makeClock(start = 1000) {
  let t = start;
  return () => t++;
}

// ---- 1. 接口存在性 ----

test('接口：getTop/qualifies/submit/clear 均可用', () => {
  const lb = createLeaderboard({ storage: null });
  assert.equal(typeof lb.getTop, 'function');
  assert.equal(typeof lb.qualifies, 'function');
  assert.equal(typeof lb.submit, 'function');
  assert.equal(typeof lb.clear, 'function');
  assert.ok(lb instanceof Leaderboard);
});

// ---- 2. 降序插入与名次 ----

test('submit：按分数降序插入并返回正确的 1-based 名次', () => {
  const lb = createLeaderboard({ storage: null, now: makeClock() });
  assert.equal(lb.submit('A', 50), 1, '首条记录名次为 1');
  assert.equal(lb.submit('B', 100), 1, '更高分插到榜首');
  assert.equal(lb.submit('C', 70), 2, '中间分名次为 2');
  assert.equal(lb.submit('D', 10), 4, '最低分排到末位');

  const scores = lb.getTop().map((e) => e.score);
  assert.deepEqual(scores, [100, 70, 50, 10], '整体按分数降序');
  const names = lb.getTop().map((e) => e.name);
  assert.deepEqual(names, ['B', 'C', 'A', 'D']);
});

// ---- 3. 并列同分 ----

test('submit：并列同分的新记录排在既有同分之后', () => {
  const lb = createLeaderboard({ storage: null, now: makeClock() });
  lb.submit('first50', 50);
  lb.submit('top', 100);
  // 再提交一个 50：应排在 first50 之后。
  const rank = lb.submit('second50', 50);
  assert.equal(rank, 3, '并列同分排在既有之后 → 名次 3');
  const names = lb.getTop().map((e) => e.name);
  assert.deepEqual(names, ['top', 'first50', 'second50']);
});

// ---- 4. 裁剪到 Top-N ----

test('submit：裁剪到上限 N，超出者被淘汰且返回 null', () => {
  const lb = createLeaderboard({ storage: null, limit: 3, now: makeClock() });
  assert.equal(lb.submit('a', 30), 1);
  assert.equal(lb.submit('b', 20), 2);
  assert.equal(lb.submit('c', 10), 3);
  assert.equal(lb.getTop().length, 3);

  // 比最低分还低 → 满榜时未入榜。
  assert.equal(lb.submit('low', 5), null, '低于最低分不入榜返回 null');
  assert.deepEqual(lb.getTop().map((e) => e.name), ['a', 'b', 'c'], '榜单不变');

  // 插到中间会把最低的挤出。
  assert.equal(lb.submit('mid', 25), 2, '插入名次 2');
  assert.deepEqual(lb.getTop().map((e) => e.score), [30, 25, 20], '仅保留前 3，10 被淘汰');
});

test('默认上限为 Top-10', () => {
  assert.equal(DEFAULT_LIMIT, 10);
  const lb = createLeaderboard({ storage: null, now: makeClock() });
  for (let i = 1; i <= 12; i++) lb.submit('p' + i, i * 10);
  const top = lb.getTop();
  assert.equal(top.length, 10, '最多保留 10 条');
  assert.equal(top[0].score, 120, '最高分在首位');
  assert.equal(top[9].score, 30, '第 10 名为 30（10、20 被淘汰）');
});

// ---- 5. qualifies 边界 ----

test('qualifies：榜未满时任意合法分数都达标', () => {
  const lb = createLeaderboard({ storage: null, limit: 3, now: makeClock() });
  assert.equal(lb.qualifies(0), true, '空榜任何分数达标');
  lb.submit('a', 100);
  lb.submit('b', 50);
  assert.equal(lb.qualifies(1), true, '未满时低分也达标');
});

test('qualifies：满榜时需严格高于最低分（并列最低不达标）', () => {
  const lb = createLeaderboard({ storage: null, limit: 3, now: makeClock() });
  lb.submit('a', 30);
  lb.submit('b', 20);
  lb.submit('c', 10);
  assert.equal(lb.qualifies(11), true, '高于最低分达标');
  assert.equal(lb.qualifies(10), false, '等于最低分不达标');
  assert.equal(lb.qualifies(5), false, '低于最低分不达标');
});

test('qualifies：非法分数返回 false', () => {
  const lb = createLeaderboard({ storage: null });
  assert.equal(lb.qualifies(NaN), false);
  assert.equal(lb.qualifies(Infinity), false);
  assert.equal(lb.qualifies('100'), false);
  assert.equal(lb.qualifies(undefined), false);
});

test('submit：非法分数返回 null 且不改变榜单', () => {
  const lb = createLeaderboard({ storage: null });
  lb.submit('a', 10);
  assert.equal(lb.submit('bad', NaN), null);
  assert.equal(lb.submit('bad', '50'), null);
  assert.deepEqual(lb.getTop().map((e) => e.name), ['a']);
});

// ---- 6. clear ----

test('clear：清空内存榜单并移除存储键', () => {
  const storage = makeMemoryStorage();
  const lb = createLeaderboard({ storage, now: makeClock() });
  lb.submit('a', 10);
  lb.submit('b', 20);
  assert.ok(storage.getItem(DEFAULT_KEY) != null, 'clear 前已持久化');

  lb.clear();
  assert.deepEqual(lb.getTop(), [], '内存已清空');
  assert.equal(storage.getItem(DEFAULT_KEY), null, '存储键已移除');
});

// ---- 7. 持久化读回（跨实例） ----

test('持久化：记录写入 storage 且可被新实例读回', () => {
  const storage = makeMemoryStorage();
  const key = 'easygame.leaderboard';
  const lb1 = createLeaderboard({ storage, key, now: makeClock() });
  lb1.submit('Alice', 100);
  lb1.submit('Bob', 200);
  lb1.submit('Cara', 50);

  // 存储中确实写入了 JSON。
  const rawText = storage.getItem(key);
  assert.ok(typeof rawText === 'string', '已写入字符串');
  const parsed = JSON.parse(rawText);
  assert.equal(parsed.length, 3);

  // 新实例读回相同数据（降序）。
  const lb2 = createLeaderboard({ storage, key });
  assert.deepEqual(lb2.getTop().map((e) => e.name), ['Bob', 'Alice', 'Cara']);
  assert.deepEqual(lb2.getTop().map((e) => e.score), [200, 100, 50]);
  // 每条含 name/score/ts。
  for (const e of lb2.getTop()) {
    assert.ok(typeof e.name === 'string');
    assert.ok(Number.isFinite(e.score));
    assert.ok(Number.isFinite(e.ts));
  }
});

test('持久化：读回后可继续 submit 与既有记录合并排序', () => {
  const storage = makeMemoryStorage();
  const lb1 = createLeaderboard({ storage, now: makeClock() });
  lb1.submit('A', 100);
  lb1.submit('B', 60);

  const lb2 = createLeaderboard({ storage, now: makeClock(5000) });
  const rank = lb2.submit('C', 80);
  assert.equal(rank, 2, '80 插到 100 与 60 之间');
  assert.deepEqual(lb2.getTop().map((e) => e.score), [100, 80, 60]);
});

// ---- 8. 降级：storage 缺失 ----

test('降级：storage 为 null 时纯内存运作，不抛异常', () => {
  const lb = createLeaderboard({ storage: null, now: makeClock() });
  assert.doesNotThrow(() => {
    lb.submit('a', 10);
    lb.submit('b', 20);
    lb.qualifies(5);
    lb.getTop();
    lb.clear();
  });
  lb.submit('c', 30);
  assert.deepEqual(lb.getTop().map((e) => e.name), ['c']);
});

// ---- 9. 降级：数据损坏 ----

test('降级：存储中数据损坏（非法 JSON）时降级为空榜且不抛', () => {
  const storage = makeMemoryStorage({ [DEFAULT_KEY]: '{not-valid-json' });
  let lb;
  assert.doesNotThrow(() => { lb = createLeaderboard({ storage }); });
  assert.deepEqual(lb.getTop(), [], '损坏数据降级为空');
  // 仍可正常提交并覆盖损坏数据。
  assert.equal(lb.submit('a', 10), 1);
});

test('降级：存储中是非数组 JSON 时降级为空榜', () => {
  const storage = makeMemoryStorage({ [DEFAULT_KEY]: '{"foo":1}' });
  const lb = createLeaderboard({ storage });
  assert.deepEqual(lb.getTop(), []);
});

test('降级：存储中数组含脏条目时过滤非法项', () => {
  const dirty = JSON.stringify([
    { name: 'ok', score: 100, ts: 1 },
    { name: 'noScore' },
    { score: 'bad' },
    null,
    42,
    { name: 'ok2', score: 50, ts: 2 },
  ]);
  const storage = makeMemoryStorage({ [DEFAULT_KEY]: dirty });
  const lb = createLeaderboard({ storage });
  assert.deepEqual(lb.getTop().map((e) => e.name), ['ok', 'ok2'], '仅保留合法条目并降序');
});

// ---- 10. 降级：读写抛错 ----

test('降级：storage 读写抛错时不冒泡异常', () => {
  const throwingStorage = {
    getItem() { throw new Error('read blocked'); },
    setItem() { throw new Error('write blocked'); },
    removeItem() { throw new Error('remove blocked'); },
  };
  let lb;
  assert.doesNotThrow(() => { lb = createLeaderboard({ storage: throwingStorage }); });
  assert.doesNotThrow(() => {
    const rank = lb.submit('a', 10);
    assert.equal(rank, 1, '写入抛错仍在内存中入榜');
    lb.clear();
  });
});
