/**
 * UI 层自测（基于 jsdom，Node 运行）。
 *
 * 运行：
 *   npm i -D jsdom
 *   node src/ui/test/ui.test.mjs
 *
 * 覆盖验收标准：
 *  - 存在开始 / 游戏中 HUD / 结束三个界面；
 *  - 开始 / 再来一局按钮点击触发对应回调；
 *  - HUD 实时显示分数并含静音切换按钮；
 *  - 静音按钮点击触发回调并切换图标。
 */
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { GameUI } from '../GameUI.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

// 构造一个隔离的 DOM 环境。
const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>');
const doc = dom.window.document;
const root = doc.getElementById('app');

const events = { start: 0, restart: 0, toggleMute: [] };
const ui = new GameUI({
  document: doc,
  root,
  onStart: () => { events.start += 1; },
  onRestart: () => { events.restart += 1; },
  onToggleMute: (muted) => { events.toggleMute.push(muted); },
});

const q = (sel) => root.querySelector(sel);
const click = (el) => {
  const ev = new dom.window.Event('click', { bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
};

console.log('UI 层自测：');

test('三个界面(start/hud/end)均存在于 DOM', () => {
  assert.ok(q('[data-screen="start"]'), '缺少开始界面');
  assert.ok(q('[data-screen="hud"]'), '缺少 HUD 界面');
  assert.ok(q('[data-screen="end"]'), '缺少结束界面');
});

test('默认仅显示开始界面', () => {
  assert.equal(ui.isVisible('start'), true);
  assert.equal(ui.isVisible('hud'), false);
  assert.equal(ui.isVisible('end'), false);
});

test('开始按钮点击触发 onStart 回调', () => {
  click(q('.ui-start-btn'));
  assert.equal(events.start, 1, 'onStart 未被触发');
});

test('showHUD 切换到 HUD 且开始界面隐藏', () => {
  ui.showHUD();
  assert.equal(ui.isVisible('hud'), true);
  assert.equal(ui.isVisible('start'), false);
});

test('setScore 实时更新 HUD 分数显示', () => {
  ui.setScore(0);
  assert.equal(q('.ui-hud-score-value').textContent, '0');
  ui.setScore(42);
  assert.equal(q('.ui-hud-score-value').textContent, '42', 'HUD 分数未实时更新');
  ui.setScore(1234);
  assert.equal(q('.ui-hud-score-value').textContent, '1234');
});

test('HUD 含静音按钮，点击触发 onToggleMute 并切换图标', () => {
  const muteBtn = q('.ui-mute-btn');
  assert.ok(muteBtn, 'HUD 缺少静音按钮');
  assert.equal(q('.ui-mute-icon').textContent, '🔊');

  click(muteBtn);
  assert.deepEqual(events.toggleMute, [true], '首次点击应回调 muted=true');
  assert.equal(q('.ui-mute-icon').textContent, '🔇', '静音后图标未切换');
  assert.equal(ui.isMuted(), true);
  assert.equal(muteBtn.getAttribute('aria-pressed'), 'true');

  click(muteBtn);
  assert.deepEqual(events.toggleMute, [true, false], '再次点击应回调 muted=false');
  assert.equal(q('.ui-mute-icon').textContent, '🔊', '取消静音后图标未恢复');
  assert.equal(ui.isMuted(), false);
});

test('showEnd 显示结束界面并设置本局得分', () => {
  ui.showEnd(99);
  assert.equal(ui.isVisible('end'), true);
  assert.equal(ui.isVisible('hud'), false);
  assert.equal(q('.ui-end-score-value').textContent, '99', '结束界面得分不正确');
});

test('再来一局按钮点击触发 onRestart 回调', () => {
  click(q('.ui-restart-btn'));
  assert.equal(events.restart, 1, 'onRestart 未被触发');
});

test('setMuted 单向同步不触发回调', () => {
  const before = events.toggleMute.length;
  ui.setMuted(true);
  assert.equal(q('.ui-mute-icon').textContent, '🔇');
  assert.equal(events.toggleMute.length, before, 'setMuted 不应触发回调');
  ui.setMuted(false);
});

test('on() 可追加回调', () => {
  let extra = 0;
  ui.on('start', () => { extra += 1; });
  click(q('.ui-start-btn'));
  assert.equal(extra, 1, '追加的 onStart 回调未触发');
});

test('destroy 后从 DOM 移除', () => {
  ui.destroy();
  assert.equal(root.querySelector('.game-ui'), null, 'destroy 未移除 DOM');
});

console.log(`\n全部通过：${passed} 项断言组。`);
