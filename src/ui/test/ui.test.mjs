/**
 * UI 层自测（基于 jsdom，Node 运行）。
 *
 * 运行：
 *   npm i -D jsdom
 *   node src/ui/test/ui.test.mjs
 *
 * 覆盖验收标准：
 *  - 存在开始 / 游戏中 HUD / 结束 / 通关胜利界面；
 *  - 开始 / 再来一局按钮点击触发对应回调；
 *  - HUD 实时显示分数、关卡指示（关卡 current/total）并含静音切换按钮；
 *  - 静音按钮点击触发回调并切换图标；
 *  - 通关界面 showWin 显示总分（负/非有限退化为 0）；
 *  - 结束/通关界面名字录入触发 onSubmitScore(name, score)；
 *  - 排行榜 showLeaderboard 名次/名字/分数渲染、空榜占位、缺字段过滤、不越界；
 *  - setLevel/showWin/showLeaderboard 对非法入参安全退化不抛错；
 *  - UI 层不 import 玩法/排行榜模块。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('setLevel 渲染 HUD 关卡指示「关卡 current/total」', () => {
  ui.setLevel(1, 3);
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 1/3');
  ui.setLevel(2, 3);
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 2/3');
});

test('setLevel 对非法入参夹取/安全退化，不越界不抛错', () => {
  // current > total → 夹取到 total
  ui.setLevel(5, 3);
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 3/3');
  // current < 1 → 夹取到 1
  ui.setLevel(0, 3);
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 1/3');
  // total < 1 → 退化为 1
  ui.setLevel(1, 0);
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 1/1');
  // 非数 → 安全退化为 1/1
  assert.doesNotThrow(() => ui.setLevel('x', NaN));
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 1/1');
  assert.doesNotThrow(() => ui.setLevel(undefined, undefined));
  assert.equal(q('.ui-hud-level-value').textContent, '关卡 1/1');
});

test('showWin 显示通关胜利界面并设置本局总分', () => {
  ui.showWin(150);
  assert.equal(ui.isVisible('win'), true);
  assert.equal(ui.isVisible('end'), false);
  assert.equal(q('.ui-win-score-value').textContent, '150');
});

test('showWin 对负/非有限分显示为 0', () => {
  ui.showWin(-5);
  assert.equal(q('.ui-win-score-value').textContent, '0');
  ui.showWin(Infinity);
  assert.equal(q('.ui-win-score-value').textContent, '0');
  ui.showWin(NaN);
  assert.equal(q('.ui-win-score-value').textContent, '0');
});

test('结束/胜利界面均含名字输入框与提交按钮', () => {
  assert.ok(q('.ui-end .ui-name-input'), '结束界面缺少名字输入框');
  assert.ok(q('.ui-end .ui-submit-btn'), '结束界面缺少提交按钮');
  assert.ok(q('.ui-win .ui-name-input'), '胜利界面缺少名字输入框');
  assert.ok(q('.ui-win .ui-submit-btn'), '胜利界面缺少提交按钮');
});

test('提交名字触发 onSubmitScore(name, score) 回调', () => {
  const calls = [];
  ui.on('submitScore', (name, score) => calls.push([name, score]));
  ui.showEnd(88); // 设定本局得分为 88
  const input = q('.ui-end .ui-name-input');
  input.value = '  小明  ';
  click(q('.ui-end .ui-submit-btn'));
  assert.deepEqual(calls, [['小明', 88]], 'onSubmitScore 未按 (name, score) 触发或未 trim');
});

test('showLeaderboard 以名次/名字/分数渲染榜单', () => {
  ui.showLeaderboard([
    { name: 'A', score: 100 },
    { name: 'B', score: 50 },
  ]);
  const rows = root.querySelectorAll('.ui-end .ui-leaderboard-row');
  assert.equal(rows.length, 2, '榜单行数不正确');
  assert.equal(rows[0].querySelector('.ui-lb-rank').textContent, '1');
  assert.equal(rows[0].querySelector('.ui-lb-name').textContent, 'A');
  assert.equal(rows[0].querySelector('.ui-lb-score').textContent, '100');
  assert.equal(rows[1].querySelector('.ui-lb-rank').textContent, '2');
  assert.equal(rows[1].querySelector('.ui-lb-name').textContent, 'B');
});

test('showLeaderboard 空榜显示占位提示', () => {
  ui.showLeaderboard([]);
  assert.ok(q('.ui-end .ui-leaderboard-empty'), '空榜缺少占位提示');
  assert.equal(root.querySelectorAll('.ui-end .ui-leaderboard-row').length, 0);
});

test('showLeaderboard 对非数组入参按空榜安全处理，不抛错', () => {
  assert.doesNotThrow(() => ui.showLeaderboard(null));
  assert.ok(q('.ui-end .ui-leaderboard-empty'));
  assert.doesNotThrow(() => ui.showLeaderboard(undefined));
  assert.ok(q('.ui-end .ui-leaderboard-empty'));
  assert.doesNotThrow(() => ui.showLeaderboard('not-array'));
  assert.ok(q('.ui-end .ui-leaderboard-empty'));
});

test('showLeaderboard 过滤缺字段/非法项，不渲染越界内容', () => {
  ui.showLeaderboard([
    { name: 'OK', score: 10 },
    { name: '', score: 5 },        // 名字为空 → 过滤
    { score: 8 },                  // 缺 name → 过滤
    { name: 'NoScore' },           // 缺 score → 过滤
    { name: 'Bad', score: NaN },   // 非有限分 → 过滤
    null,                          // 非对象 → 过滤
    { name: 'Also', score: 3 },
  ]);
  const rows = root.querySelectorAll('.ui-end .ui-leaderboard-row');
  assert.equal(rows.length, 2, '未正确过滤缺字段/非法项');
  assert.equal(rows[0].querySelector('.ui-lb-name').textContent, 'OK');
  assert.equal(rows[1].querySelector('.ui-lb-name').textContent, 'Also');
});

test('showLeaderboard 最多渲染 10 条，超出不越界', () => {
  const many = [];
  for (let i = 0; i < 25; i += 1) many.push({ name: `P${i}`, score: 100 - i });
  ui.showLeaderboard(many);
  assert.equal(root.querySelectorAll('.ui-end .ui-leaderboard-row').length, 10);
});

test('UI 层不 import 玩法/排行榜模块', () => {
  const src = fs.readFileSync(new URL('../GameUI.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"][^'"]*(game|leaderboard)[^'"]*['"]/i.test(src), 'GameUI 不应 import 玩法/排行榜模块');
});

test('destroy 后从 DOM 移除', () => {
  ui.destroy();
  assert.equal(root.querySelector('.game-ui'), null, 'destroy 未移除 DOM');
});

console.log(`\n全部通过：${passed} 项断言组。`);
