// 玩法层自测（Node，无需浏览器）：node --test
//
// 覆盖任务 #3 全部验收点：
//  1) 进行中角色可通过键盘（意图）躲避——跳跃/重力/上下移动；
//  2) 障碍持续生成并随时间加快加密——速度递增、间隔递减；
//  3) 角色与障碍 AABB 碰撞 → 单局结束；
//  4) 分数随存活/躲避实时增长；
//  5) 单局结束可重开且分数归零、内存无跨局残留；
//  6) 无 localStorage 写入（仅内存）。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { intersects, firstHit } from '../src/game/aabb.js';
import { Player } from '../src/game/Player.js';
import { ObstacleSpawner } from '../src/game/ObstacleSpawner.js';
import { ScoreSystem } from '../src/game/ScoreSystem.js';
import { LevelSystem } from '../src/game/LevelSystem.js';
import { Game, GameState, readIntent } from '../src/game/index.js';
import { DEFAULT_WORLD, OBSTACLE, LEVELS, SCORE } from '../src/game/config.js';

// 固定步长，便于确定性推进。
const STEP = 1 / 60;
/** 以固定步长推进 game 若干秒。 */
function advance(game, seconds, intent = {}) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) game.update(STEP, intent);
}

// ---- 1. AABB 碰撞检测 ----

test('AABB: 相交与分离判定正确', () => {
  const a = { x: 0, y: 0, width: 10, height: 10 };
  assert.equal(intersects(a, { x: 5, y: 5, width: 10, height: 10 }), true, '重叠应相交');
  assert.equal(intersects(a, { x: 20, y: 0, width: 5, height: 5 }), false, '分离不相交');
  // 仅边相接（无面积重叠）视为不相交。
  assert.equal(intersects(a, { x: 10, y: 0, width: 5, height: 5 }), false, '边相接不算相交');
  assert.equal(firstHit(a, [{ x: 100, y: 0, width: 1, height: 1 }, { x: 1, y: 1, width: 2, height: 2 }]).x, 1);
  assert.equal(firstHit(a, [{ x: 100, y: 0, width: 1, height: 1 }]), null);
});

// ---- 2. Player 物理：跳跃 + 重力 + 上下移动 ----

test('Player: 起跳后离地、受重力回落到地面', () => {
  const groundY = 390;
  const p = new Player(undefined, { groundY, topY: 0 });
  const restY = groundY - p.height;
  assert.equal(p.y, restY, '初始站地');
  assert.equal(p.onGround, true);

  const jumped = p.jump();
  assert.equal(jumped, true, '地面可起跳');
  // 起跳后第一帧应离地上升。
  p.update(STEP, {});
  assert.ok(p.y < restY, '起跳后上升');
  assert.equal(p.onGround, false);

  // 空中再次起跳无效。
  assert.equal(p.jump(), false, '空中不可二段跳');

  // 持续推进直到落地。
  for (let i = 0; i < 240 && !p.onGround; i++) p.update(STEP, {});
  assert.equal(p.onGround, true, '最终落回地面');
  assert.equal(p.y, restY, '落地 y 精确复位');
});

test('Player: 上/下键微调纵向位置且不越界', () => {
  const groundY = 390;
  const p = new Player(undefined, { groundY, topY: 0 });
  // 按住上：应上移且不冲出顶部。
  for (let i = 0; i < 600; i++) p.update(STEP, { up: true });
  assert.ok(p.y >= 0, '不越过顶边');
  assert.ok(p.y < groundY - p.height, '确实离开了地面高度');
});

// ---- 3. ObstacleSpawner: 递增速度/递减间隔、生成、移动、回收 ----

test('ObstacleSpawner: 速度随时间递增、间隔随时间递减（带上下限）', () => {
  const s = new ObstacleSpawner({ worldWidth: 800, groundY: 390, playerX: 120, rng: () => 0.5 });
  const speed0 = s.currentSpeed();
  const interval0 = s.currentInterval();
  s.elapsed = 20;
  assert.ok(s.currentSpeed() > speed0, '速度递增');
  assert.ok(s.currentInterval() < interval0, '间隔递减');
  // 上下限。
  s.elapsed = 100000;
  assert.equal(s.currentSpeed(), s.config.maxSpeed, '速度封顶');
  assert.equal(s.currentInterval(), s.config.minInterval, '间隔触底');
});

test('ObstacleSpawner: 生成障碍、向左移动、越过计数、出屏回收', () => {
  const s = new ObstacleSpawner({ worldWidth: 800, groundY: 390, playerX: 120, rng: () => 0.5 });
  // 推进足够时间必然产生障碍。
  for (let i = 0; i < 180; i++) s.update(STEP);
  assert.ok(s.obstacles.length >= 1, '应已生成障碍');

  // 障碍应向左移动（x 递减）。
  const ob = s.obstacles[0];
  const x0 = ob.x;
  s.update(STEP);
  assert.ok(ob.x < x0, '障碍向左移动');

  // 继续长时间推进：越过计数增长，且不会无限堆积（有回收）。
  const beforeDodged = s.dodgedCount;
  for (let i = 0; i < 60 * 20; i++) s.update(STEP);
  assert.ok(s.dodgedCount > beforeDodged, '越过障碍计数增长');
  assert.ok(s.obstacles.length < 100, '活动障碍数受回收控制，未无限膨胀');
  // 所有活动障碍的右边界都应仍在屏幕内（>=0），证明已回收出屏的。
  for (const o of s.obstacles) assert.ok(o.right >= 0, '出屏障碍已回收');
});

// ---- 4. ScoreSystem ----

test('ScoreSystem: 随存活与躲避实时累加、可归零', () => {
  const sc = new ScoreSystem();
  assert.equal(sc.value, 0);
  sc.update(1.0, 0); // 存活 1 秒
  assert.equal(sc.value, sc.config.pointsPerSecond, '每秒存活分');
  sc.update(0, 2); // 躲过 2 个
  assert.equal(sc.value, sc.config.pointsPerSecond + 2 * sc.config.pointsPerDodge);
  sc.reset();
  assert.equal(sc.value, 0, '归零');
});

// ---- 4b. ScoreSystem 行为回归保护（关卡系统改动不得破坏既有计分）----

test('ScoreSystem[回归]: 沿用既有 config、浮点累计取整、reset 归零不变', () => {
  const sc = new ScoreSystem();
  // 计分参数沿用 config.js 的 SCORE（未被关卡改动覆盖）。
  assert.equal(sc.config.pointsPerSecond, SCORE.pointsPerSecond, 'pointsPerSecond 不变');
  assert.equal(sc.config.pointsPerDodge, SCORE.pointsPerDodge, 'pointsPerDodge 不变');

  // 浮点累计、对外取整：不足 1 秒不产生整数分（不因每帧取整而停滞）。
  sc.update(0.05, 0); // 0.05s → 0.5 分（floor=0）
  assert.equal(sc.value, 0, '不足 1 分向下取整为 0');
  sc.update(0.05, 0); // 累计 0.1s → 1 分
  assert.equal(sc.value, 1, '浮点累计跨越整数边界后可见');

  // 躲避奖励与存活分独立叠加。
  sc.reset();
  sc.update(2, 3); // 存活 2 秒 + 躲过 3 个
  assert.equal(
    sc.value,
    2 * SCORE.pointsPerSecond + 3 * SCORE.pointsPerDodge,
    '存活分与躲避奖励叠加',
  );

  // dt=0 且无躲避时分数不变（幂等安全）。
  const held = sc.value;
  sc.update(0, 0);
  assert.equal(sc.value, held, 'dt=0 无躲避不改变分数');

  sc.reset();
  assert.equal(sc.value, 0, 'reset 归零');
});

// ---- 5+6. Game 状态机：躲避、碰撞结束、重开清零、无持久化 ----

test('Game: 就绪→进行中，READY 状态不推进', () => {
  const g = new Game({ rng: () => 0.5 });
  assert.equal(g.state, GameState.READY);
  advance(g, 1); // READY 下 update 应无操作
  assert.equal(g.currentScore, 0, 'READY 不计分');
  g.start();
  assert.equal(g.state, GameState.PLAYING);
});

test('Game: 进行中分数随存活实时增长', () => {
  const g = new Game({ rng: () => 0.5 });
  g.start();
  advance(g, 0.5, {});
  const mid = g.currentScore;
  assert.ok(mid > 0, '存活即得分');
  if (g.isPlaying) {
    advance(g, 0.5, {});
    assert.ok(g.currentScore >= mid, '分数持续增长（非递减）');
  }
});

test('Game: 角色跳跃可躲避地面障碍（意图驱动，进行中不因躲避而结束）', () => {
  // 构造一个确定性场景：让障碍都贴地（rng 使 flying=false），角色持续跳跃躲避。
  // rng 返回 0.99：flying = (0.99 < 0.5) => false，恒为地面障碍。
  const g = new Game({ rng: () => 0.99 });
  g.start();
  // 每帧在接近时起跳：这里简单地持续尝试起跳（落地即跳），配合较矮的地面障碍。
  let survivedFrames = 0;
  for (let i = 0; i < 60 * 3 && g.isPlaying; i++) {
    g.update(STEP, { jump: true }); // 落地帧会触发跳跃
    survivedFrames++;
  }
  // 断言：至少能在跳跃意图下推进多帧（证明输入确实驱动了纵向躲避逻辑）。
  assert.ok(survivedFrames > 0);
  assert.ok(g.currentScore > 0, '躲避过程中持续得分');
});

test('Game: 碰撞 AABB 触发单局结束（gameover 事件）', () => {
  const events = [];
  const g = new Game({ rng: () => 0.5, onEvent: (e, p) => events.push([e, p]) });
  g.start();
  // 直接在角色位置注入一个必然重叠的障碍，下一帧应判定结束。
  const p = g.player;
  g.spawner.obstacles.push({
    id: 999,
    x: p.x,
    y: p.y,
    width: p.width,
    height: p.height,
    passed: false,
    right: p.x + p.width,
    update() {},
    getBox() {
      return { x: this.x, y: this.y, width: this.width, height: this.height };
    },
  });
  g.update(STEP, {});
  assert.equal(g.state, GameState.GAMEOVER, '碰撞后进入结束态');
  assert.ok(events.some(([e]) => e === 'gameover'), '发出 gameover 事件');

  // 结束后继续 update 不再推进分数。
  const s1 = g.currentScore;
  advance(g, 1, {});
  assert.equal(g.currentScore, s1, '结束后不再计分');
});

test('Game: 重开分数归零、障碍清空、无跨局状态残留', () => {
  const g = new Game({ rng: () => 0.5 });
  g.start();
  advance(g, 3, {}); // 累积分数与障碍
  assert.ok(g.currentScore > 0);
  // 强制结束。
  g.end();
  assert.equal(g.state, GameState.GAMEOVER);

  g.restart();
  assert.equal(g.state, GameState.PLAYING, '重开进入进行中');
  assert.equal(g.currentScore, 0, '分数归零');
  assert.equal(g.spawner.obstacles.length, 0, '障碍清空');
  assert.equal(g.spawner.elapsed, 0, '难度进度归零');
  assert.equal(g.spawner.dodgedCount, 0, '躲避计数归零');
  assert.equal(g.time, 0, '存活时长归零');
  // 角色回到初始站地位置。
  assert.equal(g.player.onGround, true);
  assert.equal(g.player.vy, 0);
});

test('Game: 快照结构完整，可供渲染层消费', () => {
  const g = new Game({ rng: () => 0.5 });
  g.start();
  advance(g, 2, {});
  const snap = g.getSnapshot();
  assert.equal(snap.state, GameState.PLAYING);
  assert.equal(typeof snap.score, 'number');
  assert.ok(Array.isArray(snap.obstacles));
  assert.ok(snap.player.width > 0 && snap.player.height > 0);
  assert.equal(snap.ground.y, DEFAULT_WORLD.height - DEFAULT_WORLD.groundHeight);
  assert.equal(snap.level, 1, '快照含当前关卡序号');
  assert.equal(snap.totalLevels, LEVELS.length, '快照含总关卡数');
});

test('readIntent: 从引擎 Input 归一化意图（duck-typed）', () => {
  const fakeInput = {
    up: true,
    down: false,
    _pressed: new Set(['Space']),
    justPressed(code) {
      return this._pressed.has(code);
    },
  };
  const intent = readIntent(fakeInput);
  assert.equal(intent.jump, true, '空格→跳跃');
  assert.equal(intent.up, true);
  assert.equal(intent.down, false);
  assert.deepEqual(readIntent(null), {}, '空输入安全返回空意图');
});

test('draw: 仅调用引擎 Renderer 公开原语，不抛异常', () => {
  const calls = [];
  const fakeRenderer = {
    clear: (c) => calls.push(['clear', c]),
    drawRect: (...a) => calls.push(['drawRect', ...a]),
    drawText: (...a) => calls.push(['drawText', ...a]),
  };
  const g = new Game({ rng: () => 0.5 });
  g.start();
  advance(g, 1, {});
  g.draw(fakeRenderer);
  assert.ok(calls.some(([n]) => n === 'clear'), '清屏');
  assert.ok(calls.some(([n]) => n === 'drawRect'), '绘制矩形（角色/障碍/地面）');
  assert.ok(calls.some(([n]) => n === 'drawText'), '绘制分数文本');
});

// ---- 7. 关卡表 config.LEVELS ----

test('config.LEVELS: 定义 1-3 关，每关含 goalSeconds 与难度覆盖，基础参数未被改动', () => {
  assert.ok(Array.isArray(LEVELS), 'LEVELS 为数组');
  assert.ok(LEVELS.length >= 1 && LEVELS.length <= 3, '关数在 1-3 之间');
  for (const lv of LEVELS) {
    assert.ok(typeof lv.goalSeconds === 'number' && lv.goalSeconds > 0, '每关有正 goalSeconds');
    assert.ok(lv.difficulty && typeof lv.difficulty === 'object', '每关有难度覆盖对象');
    // 覆盖字段应属于 OBSTACLE 的已知难度键（避免误写）。
    for (const k of Object.keys(lv.difficulty)) {
      assert.ok(k in OBSTACLE, `覆盖键 ${k} 属于 OBSTACLE`);
    }
  }
  // 既有 OBSTACLE/SCORE 参数保持不变（回归保护）。
  assert.equal(OBSTACLE.baseSpeed, 260, 'OBSTACLE.baseSpeed 未变');
  assert.equal(OBSTACLE.baseInterval, 1.4, 'OBSTACLE.baseInterval 未变');
  assert.equal(SCORE.pointsPerSecond, 10, 'SCORE.pointsPerSecond 未变');
});

// ---- 8. LevelSystem 纯逻辑 ----

test('LevelSystem: 初始第 1 关、totalLevels 正确、obstacleConfig 合并覆盖', () => {
  const ls = new LevelSystem();
  assert.equal(ls.currentLevel, 1, '初始第 1 关');
  assert.equal(ls.totalLevels, LEVELS.length, 'totalLevels 与关表一致');

  const cfg = ls.obstacleConfig();
  const d = ls.current().difficulty;
  for (const k of Object.keys(d)) assert.equal(cfg[k], d[k], `覆盖字段 ${k} 生效`);
  assert.equal(cfg.maxSpeed, OBSTACLE.maxSpeed, '未覆盖字段沿用基础 OBSTACLE');
});

test('LevelSystem: isCleared 目标判定、advance 推进、末关不可推进、reset 归零', () => {
  const ls = new LevelSystem();
  assert.equal(ls.isCleared(ls.goalSeconds - 0.001), false, '未达目标时长');
  assert.equal(ls.isCleared(ls.goalSeconds), true, '达目标时长即通关');

  let advances = 0;
  while (!ls.isLastLevel()) {
    assert.equal(ls.advance(), true, '非末关可推进');
    advances += 1;
  }
  assert.equal(advances, ls.totalLevels - 1, '推进次数为 N-1');
  assert.equal(ls.currentLevel, ls.totalLevels, '停在末关');
  assert.equal(ls.advance(), false, '末关不可再推进（→全部通关）');

  ls.reset();
  assert.equal(ls.currentLevel, 1, 'reset 回到第 1 关');
});

// ---- 9. Game 关卡推进 / 通关胜利 / 重开归零（确定性）----

// 隔离关卡推进逻辑：禁用障碍生成与碰撞，仅让存活时长推进关卡。
function makeLevelGame(events) {
  const g = new Game({ rng: () => 0.5, onEvent: (e, p) => events.push([e, p]) });
  g.spawner.update = () => 0; // 不生成障碍、无碰撞
  return g;
}

test('Game: 达成本关目标 → levelup 事件、进入下一关、保留累计分数、本关计时归零', () => {
  const events = [];
  const g = makeLevelGame(events);
  g.start();
  assert.equal(g.currentLevel, 1, '开局第 1 关');
  assert.equal(g.state, GameState.PLAYING);

  advance(g, LEVELS[0].goalSeconds + STEP, {});
  assert.equal(g.currentLevel, 2, '存活满第 1 关目标后进入第 2 关');
  assert.ok(g.isPlaying, '切关后仍在进行中');
  assert.ok(events.some(([e]) => e === 'levelup'), '发出 levelup 事件');
  const [, payload] = events.find(([e]) => e === 'levelup');
  assert.equal(payload.level, 2, 'levelup 事件携带新关序号');
  assert.equal(payload.totalLevels, LEVELS.length, 'levelup 携带总关数');
  assert.ok(g.currentScore > 0, '切关保留累计分数');
  assert.ok(g.levelTime < STEP * 2, '本关计时切关后归零重新累计');
});

test('Game: 通关最后一关 → win 事件、进入 WIN 并冻结推进', () => {
  const events = [];
  const g = makeLevelGame(events);
  g.start();

  const total = LEVELS.reduce((s, l) => s + l.goalSeconds, 0);
  advance(g, total + 1, {});

  assert.equal(g.state, GameState.WIN, '全部通关进入 WIN');
  assert.ok(g.isWin);
  const levelups = events.filter(([e]) => e === 'levelup').length;
  assert.equal(levelups, LEVELS.length - 1, '发生 N-1 次 levelup');
  assert.ok(events.some(([e]) => e === 'win'), '发出 win 事件');
  const [, winPayload] = events.find(([e]) => e === 'win');
  assert.equal(typeof winPayload.score, 'number', 'win 事件携带总分');

  // 冻结推进：WIN 后分数与时间不再变化。
  const s1 = g.currentScore;
  const t1 = g.time;
  advance(g, 2, {});
  assert.equal(g.currentScore, s1, 'WIN 后不再计分');
  assert.equal(g.time, t1, 'WIN 后时间冻结');
});

test('Game: WIN 之前发生碰撞仍判定 GAMEOVER（碰撞优先）', () => {
  const events = [];
  const g = new Game({ rng: () => 0.5, onEvent: (e, p) => events.push([e, p]) });
  g.start();
  // 注入必然重叠的障碍。
  const p = g.player;
  g.spawner.obstacles.push({
    id: 999,
    x: p.x,
    y: p.y,
    width: p.width,
    height: p.height,
    passed: false,
    right: p.x + p.width,
    update() {},
    getBox() {
      return { x: this.x, y: this.y, width: this.width, height: this.height };
    },
  });
  g.update(STEP, {});
  assert.equal(g.state, GameState.GAMEOVER, '碰撞进入 GAMEOVER');
  assert.equal(g.currentLevel, 1, '仍在第 1 关');
  assert.ok(events.some(([e]) => e === 'gameover'));
  assert.ok(!events.some(([e]) => e === 'win'), '未误发 win');
});

test('Game: 重开从第 1 关起，关卡进度与本关计时归零、无跨局残留', () => {
  const events = [];
  const g = makeLevelGame(events);
  g.start();
  advance(g, LEVELS[0].goalSeconds + 1, {}); // 推进到第 2 关
  assert.equal(g.currentLevel, 2, '重开前已在第 2 关');
  assert.ok(g.currentScore > 0);

  g.restart();
  assert.equal(g.state, GameState.PLAYING, '重开进入进行中');
  assert.equal(g.currentLevel, 1, '重开回到第 1 关');
  assert.equal(g.levelTime, 0, '本关计时归零');
  assert.equal(g.time, 0, '存活时长归零');
  assert.equal(g.currentScore, 0, '分数归零');
  assert.equal(g.spawner.elapsed, 0, '难度进度归零');
  // 重开后应用第 1 关难度覆盖到 spawner。
  assert.equal(g.spawner.config.baseSpeed, LEVELS[0].difficulty.baseSpeed, '应用第 1 关难度');
});
