// 引擎自测（Node，无需浏览器）：用 mock 的 DOM / raf / performance
// 对 Renderer、GameLoop、Input 做确定性验证。
//
// 运行：node --test   （在仓库根目录）
//
// 说明：三个引擎模块的浏览器 API 依赖都做了可注入或按 code/属性访问的设计，
// 因此可在 Node 中以轻量 mock 完整覆盖其行为逻辑。

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Renderer } from '../src/engine/Renderer.js';
import { GameLoop } from '../src/engine/GameLoop.js';
import { Input } from '../src/engine/index.js';

// ---- 测试替身 ----

/** 记录所有调用的 2D 上下文。 */
function makeMockCtx() {
  const calls = [];
  const state = { fillStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1 };
  const rec = (name) => (...args) => calls.push({ name, args, fillStyle: state.fillStyle });
  return {
    calls,
    state,
    setTransform: rec('setTransform'),
    save: rec('save'),
    restore: rec('restore'),
    fillRect: rec('fillRect'),
    clearRect: rec('clearRect'),
    drawImage: rec('drawImage'),
    fillText: rec('fillText'),
    strokeText: rec('strokeText'),
    translate: rec('translate'),
    rotate: rec('rotate'),
    scale: rec('scale'),
    set fillStyle(v) { state.fillStyle = v; },
    get fillStyle() { return state.fillStyle; },
    set font(v) { state.font = v; },
    get font() { return state.font; },
    set textAlign(v) { state.textAlign = v; },
    get textAlign() { return state.textAlign; },
    set textBaseline(v) { state.textBaseline = v; },
    get textBaseline() { return state.textBaseline; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get globalAlpha() { return state.globalAlpha; },
    set lineWidth(v) {}, get lineWidth() { return 0; },
    set strokeStyle(v) {}, get strokeStyle() { return ''; },
  };
}

function makeMockCanvas(cssW = 800, cssH = 600) {
  const ctx = makeMockCtx();
  return {
    clientWidth: cssW,
    clientHeight: cssH,
    width: 0,
    height: 0,
    getContext: () => ctx,
    _ctx: ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: cssW, height: cssH }),
  };
}

/** 简单的 EventTarget 替身，支持 dispatch。 */
function makeMockTarget() {
  const handlers = new Map();
  return {
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      handlers.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of handlers.get(type) ?? []) fn(event);
    },
    _handlers: handlers,
  };
}

// ---- Renderer ----

test('Renderer: DPR 缩放与逻辑尺寸', () => {
  const prevDpr = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 2;
  try {
    const canvas = makeMockCanvas(800, 600);
    const r = new Renderer(canvas, { background: '#123456' });
    assert.equal(r.width, 800, '逻辑宽为 CSS 像素');
    assert.equal(r.height, 600, '逻辑高为 CSS 像素');
    assert.equal(r.dpr, 2);
    assert.equal(canvas.width, 1600, 'backing store = css * dpr');
    assert.equal(canvas.height, 1200);
    // 变换应设为 dpr 缩放。
    const st = canvas._ctx.calls.find((c) => c.name === 'setTransform');
    assert.deepEqual(st.args, [2, 0, 0, 2, 0, 0]);
  } finally {
    globalThis.devicePixelRatio = prevDpr;
  }
});

test('Renderer: clear / drawRect / drawText / drawSprite 调用底层 API', () => {
  const canvas = makeMockCanvas(400, 300);
  const r = new Renderer(canvas, { background: '#abcdef' });
  const ctx = canvas._ctx;
  ctx.calls.length = 0;

  r.clear();
  const clearFill = ctx.calls.find((c) => c.name === 'fillRect');
  assert.equal(clearFill.fillStyle, '#abcdef', 'clear() 使用背景色');
  assert.deepEqual(clearFill.args, [0, 0, 400, 300]);

  r.clear(null);
  assert.ok(ctx.calls.some((c) => c.name === 'clearRect'), 'clear(null) 走 clearRect');

  r.drawRect(10, 20, 30, 40, '#ff0000');
  const rect = ctx.calls.filter((c) => c.name === 'fillRect').pop();
  assert.deepEqual(rect.args, [10, 20, 30, 40]);
  assert.equal(rect.fillStyle, '#ff0000');

  r.drawText('hi', 5, 6, { color: '#00ff00', align: 'center' });
  const txt = ctx.calls.find((c) => c.name === 'fillText');
  assert.deepEqual(txt.args, ['hi', 5, 6]);
  assert.equal(ctx.state.textAlign, 'center');

  const img = { width: 16, height: 16 };
  r.drawSprite(img, 100, 100, 16, 16);
  assert.ok(ctx.calls.some((c) => c.name === 'drawImage'), 'drawSprite 调用 drawImage');
  assert.ok(ctx.calls.some((c) => c.name === 'translate'), 'drawSprite 以中心为锚点 translate');
});

// ---- GameLoop ----

test('GameLoop: 可变步长 update(dt)/render 与 start/stop', () => {
  let time = 1000;
  const frames = [];
  let rafCb = null;
  const loop = new GameLoop({
    update: (dt) => frames.push(dt),
    render: () => {},
    now: () => time,
    raf: (cb) => { rafCb = cb; return 1; },
    cancelRaf: () => { rafCb = null; },
  });

  loop.start();
  assert.equal(loop.running, true);

  // 推进 16ms -> dt ≈ 0.016s
  time = 1016;
  rafCb();
  time = 1032;
  rafCb();

  assert.equal(frames.length, 2);
  assert.ok(Math.abs(frames[0] - 0.016) < 1e-6, `dt≈0.016，实际 ${frames[0]}`);

  loop.stop();
  assert.equal(loop.running, false);
  assert.equal(rafCb, null, 'stop 后取消调度');
});

test('GameLoop: 固定步长累加器按整步推进 update', () => {
  let time = 0;
  let renderAlpha = -1;
  let updateCount = 0;
  let rafCb = null;
  const step = 1 / 60; // ≈16.667ms
  const loop = new GameLoop({
    fixedStep: step,
    update: () => { updateCount += 1; },
    render: (a) => { renderAlpha = a; },
    now: () => time,
    raf: (cb) => { rafCb = cb; return 1; },
    cancelRaf: () => {},
  });

  loop.start();
  // 一帧过去 50ms：50/16.667 ≈ 3 步。
  time = 50;
  rafCb();
  assert.equal(updateCount, 3, '50ms 应推进 3 个固定步');
  assert.ok(renderAlpha >= 0 && renderAlpha < 1, 'render 收到 [0,1) 插值');

  // 再来 16ms：不足一步，累加暂存，不 update。
  const before = updateCount;
  time = 66;
  rafCb();
  assert.equal(updateCount, before, '不足一整步不推进');
});

test('GameLoop: pause 暂停 update，resume 无 dt 跳变', () => {
  let time = 0;
  let updates = 0;
  let rafCb = null;
  const loop = new GameLoop({
    update: () => { updates += 1; },
    render: () => {},
    now: () => time,
    raf: (cb) => { rafCb = cb; return 1; },
    cancelRaf: () => {},
  });
  loop.start();
  time = 16; rafCb();
  assert.equal(updates, 1);

  loop.pause();
  assert.equal(loop.paused, true);
  time = 5000; rafCb(); // 暂停期间即便过了很久也不 update
  assert.equal(updates, 1, '暂停期间不推进逻辑');

  loop.resume();
  assert.equal(loop.paused, false);
  time = 5016; rafCb();
  assert.equal(updates, 2, 'resume 后恢复推进');
});

test('GameLoop: 超长帧被 maxFrameTime 钳制', () => {
  let time = 0;
  let dt = null;
  let rafCb = null;
  const loop = new GameLoop({
    maxFrameTime: 0.25,
    update: (d) => { dt = d; },
    render: () => {},
    now: () => time,
    raf: (cb) => { rafCb = cb; return 1; },
    cancelRaf: () => {},
  });
  loop.start();
  time = 10000; // 10s 的巨帧
  rafCb();
  assert.equal(dt, 0.25, 'dt 被钳制到 maxFrameTime');
});

// ---- Input ----

test('Input: 方向键与空格按下状态', () => {
  const target = makeMockTarget();
  const input = new Input({ target });
  input.attach();

  target.dispatch('keydown', { code: 'ArrowLeft', preventDefault() {} });
  assert.equal(input.left, true);
  assert.equal(input.isDown('ArrowLeft'), true);

  target.dispatch('keydown', { code: 'Space', preventDefault() {} });
  assert.equal(input.space, true);

  target.dispatch('keydown', { code: 'KeyW', preventDefault() {} });
  assert.equal(input.up, true, 'WASD 映射到方向');

  target.dispatch('keyup', { code: 'ArrowLeft', preventDefault() {} });
  assert.equal(input.left, false);

  const st = input.getState();
  assert.equal(st.space, true);
  assert.ok(st.keys.includes('Space'));
});

test('Input: justPressed/justReleased 边沿在 update 后清空', () => {
  const target = makeMockTarget();
  const input = new Input({ target });
  input.attach();

  target.dispatch('keydown', { code: 'Space', preventDefault() {} });
  assert.equal(input.justPressed('Space'), true);
  // 自动重复不应再次触发边沿。
  target.dispatch('keydown', { code: 'Space', repeat: true, preventDefault() {} });
  assert.equal(input.justPressed('Space'), true);

  input.update();
  assert.equal(input.justPressed('Space'), false, 'update 后边沿清空');
  assert.equal(input.isDown('Space'), true, '持续按住状态保留');

  target.dispatch('keyup', { code: 'Space', preventDefault() {} });
  assert.equal(input.justReleased('Space'), true);
  input.update();
  assert.equal(input.justReleased('Space'), false);
});

test('Input: 鼠标位置、按下与点击', () => {
  const target = makeMockTarget();
  const canvas = makeMockCanvas(800, 600);
  // canvas 也需作为鼠标事件目标：复用 mock target 的 dispatch。
  const mouseTarget = makeMockTarget();
  canvas.addEventListener = mouseTarget.addEventListener;
  canvas.removeEventListener = mouseTarget.removeEventListener;

  const input = new Input({ target, canvas });
  input.attach();

  mouseTarget.dispatch('mousemove', { clientX: 120, clientY: 80 });
  assert.equal(input.mouse.x, 120);
  assert.equal(input.mouse.y, 80);

  mouseTarget.dispatch('mousedown', { clientX: 120, clientY: 80 });
  assert.equal(input.mouse.down, true);
  mouseTarget.dispatch('mouseup', { clientX: 120, clientY: 80 });
  assert.equal(input.mouse.down, false);

  mouseTarget.dispatch('click', { clientX: 200, clientY: 150 });
  assert.equal(input.mouse.clicked, true);
  assert.equal(input.mouse.clicks.length, 1);
  assert.deepEqual(input.mouse.clicks[0], { x: 200, y: 150 });

  input.update();
  assert.equal(input.mouse.clicked, false, 'update 后点击边沿清空');
  assert.equal(input.mouse.clicks.length, 0);
});

test('Input: 失焦释放按键，detach 后复位', () => {
  const target = makeMockTarget();
  const input = new Input({ target });
  input.attach();
  target.dispatch('keydown', { code: 'ArrowRight', preventDefault() {} });
  assert.equal(input.right, true);
  target.dispatch('blur', {});
  assert.equal(input.right, false, 'blur 释放粘键');

  target.dispatch('keydown', { code: 'ArrowUp', preventDefault() {} });
  input.detach();
  assert.equal(input.up, false, 'detach 复位状态');
});
