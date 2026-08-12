/**
 * UI 层自测（基于 jsdom，Node 运行）。
 *
 * 运行：
 *   npm i -D jsdom
 *   node src/ui/test/ui.test.mjs
 *
 * 覆盖验收标准：
 *  - 存在开始 / 游戏中 HUD / 过关过场 / 结束 / 胜利界面；
 *  - 开始 / 再来一局按钮点击触发对应回调；
 *  - HUD 实时显示分数、当前关卡序号/总数与目标进度，并含静音切换按钮；
 *  - 静音按钮点击触发回调并切换图标；
 *  - levelclear 触发过关提示、win 触发胜利界面并显示总分；
 *  - 结束/胜利界面渲染传入的排行榜 Top 列表并在入榜时显示本局名次；
 *  - 名字录入通过 onSubmitScore 回调上报；
 *  - （可选）选关按钮点击触发 onSelectLevel 回调。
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

const events = { start: 0, restart: 0, toggleMute: [], submitScore: [], selectLevel: [] };
const ui = new GameUI({
  document: doc,
  root,
  onStart: () => { events.start += 1; },
  onRestart: () => { events.restart += 1; },
  onToggleMute: (muted) => { events.toggleMute.push(muted); },
  onSubmitScore: (name) => { events.submitScore.push(name); },
  onSelectLevel: (index) => { events.selectLevel.push(index); },
});

const q = (sel) => root.querySelector(sel);
const click = (el) => {
  const ev = new dom.window.Event('click', { bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
};

console.log('UI 层自测：');

test('五个界面(start/hud/levelclear/end/win)均存在于 DOM', () => {
  assert.ok(q('[data-screen="start"]'), '缺少开始界面');
  assert.ok(q('[data-screen="hud"]'), '缺少 HUD 界面');
  assert.ok(q('[data-screen="levelclear"]'), '缺少过关过场界面');
  assert.ok(q('[data-screen="end"]'), '缺少结束界面');
  assert.ok(q('[data-screen="win"]'), '缺少胜利界面');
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

test('showLevel 实时显示当前关卡序号/总数', () => {
  ui.showLevel(1, 3);
  assert.equal(q('.ui-hud-level-text').textContent, '第 1/3 关');
  ui.showLevel(2, 3);
  assert.equal(q('.ui-hud-level-text').textContent, '第 2/3 关', 'HUD 关卡进度未更新');
});

test('showLevel 传入进度时显示进度条并设置宽度', () => {
  // 无进度时进度条隐藏。
  ui.showLevel(2, 3);
  assert.ok(q('.ui-hud-progress').classList.contains('is-hidden'), '无进度应隐藏进度条');
  // 传入 0..1 进度。
  ui.showLevel(2, 3, 0.5);
  assert.equal(q('.ui-hud-progress').classList.contains('is-hidden'), false, '有进度应显示进度条');
  assert.equal(q('.ui-hud-progress-fill').style.width, '50%', '进度条宽度不正确');
});

test('showLevelClear 显示过关过场提示且文案正确', () => {
  ui.showHUD();
  ui.showLevelClear();
  assert.equal(ui.isVisible('levelclear'), true, '过关提示未显示');
  assert.equal(q('.ui-levelclear-text').textContent, '过关！');
  // HUD 仍在背后（过场覆盖而非切换）。
  assert.equal(ui.isVisible('hud'), true, '过场提示不应隐藏 HUD');
  // 自定义文案。
  ui.showLevelClear('第 1 关完成！');
  assert.equal(q('.ui-levelclear-text').textContent, '第 1 关完成！');
  ui.hideLevelClear();
  assert.equal(ui.isVisible('levelclear'), false, '过关提示未隐藏');
});

test('showLevelClear 到时自动隐藏', () => {
  const realSetTimeout = dom.window.setTimeout;
  let captured = null;
  // 用桩捕获自动隐藏回调，避免依赖真实计时器，保证同步可断言。
  dom.window.setTimeout = (fn) => { captured = fn; return 123; };
  try {
    ui.showHUD();
    ui.showLevelClear('过关！', 20);
    assert.equal(ui.isVisible('levelclear'), true);
    assert.equal(typeof captured, 'function', '应注册自动隐藏计时器');
    captured(); // 手动触发到时
    assert.equal(ui.isVisible('levelclear'), false, '到时应自动隐藏过场提示');
  } finally {
    dom.window.setTimeout = realSetTimeout;
  }
});

test('showWin 显示胜利界面并展示本局总分', () => {
  ui.showWin(888);
  assert.equal(ui.isVisible('win'), true, '胜利界面未显示');
  assert.equal(ui.isVisible('hud'), false);
  assert.equal(q('.ui-win-score-value').textContent, '888', '胜利界面总分不正确');
});

test('renderLeaderboard 在结束与胜利界面同步渲染 Top 列表', () => {
  const list = [
    { name: '小明', score: 300 },
    { name: '小红', score: 200 },
    { name: '小刚', score: 100 },
  ];
  ui.renderLeaderboard(list);
  const endItems = root.querySelectorAll('.ui-end-leaderboard .ui-lb-item');
  const winItems = root.querySelectorAll('.ui-win-leaderboard .ui-lb-item');
  assert.equal(endItems.length, 3, '结束界面榜单条目数不正确');
  assert.equal(winItems.length, 3, '胜利界面榜单条目数不正确');
  assert.equal(endItems[0].querySelector('.ui-lb-name').textContent, '小明');
  assert.equal(endItems[0].querySelector('.ui-lb-score').textContent, '300');
  assert.equal(endItems[2].querySelector('.ui-lb-name').textContent, '小刚');
});

test('renderLeaderboard 对名字做文本转义（防注入）', () => {
  ui.renderLeaderboard([{ name: '<img src=x>', score: 10 }]);
  const nameEl = q('.ui-end-leaderboard .ui-lb-item .ui-lb-name');
  assert.equal(nameEl.textContent, '<img src=x>');
  assert.equal(nameEl.querySelector('img'), null, '名字不应被当作 HTML 解析');
});

test('promptNameEntry 展示本局名次并高亮榜单对应行', () => {
  ui.promptNameEntry(2);
  const endRank = q('.ui-end-rank');
  assert.equal(endRank.classList.contains('is-hidden'), false, '入榜应显示名次');
  assert.match(endRank.querySelector('.ui-rank-text').textContent, /2/, '名次文案应含名次');
  // 重新渲染榜单后第 2 名应被高亮为本局成绩。
  ui.renderLeaderboard([
    { name: 'A', score: 300 },
    { name: '我', score: 200 },
    { name: 'C', score: 100 },
  ]);
  const items = root.querySelectorAll('.ui-end-leaderboard .ui-lb-item');
  assert.ok(items[1].classList.contains('is-me'), '本局名次行应高亮');
  assert.equal(items[0].classList.contains('is-me'), false);
});

test('名字录入表单提交触发 onSubmitScore 回调并隐藏表单', () => {
  ui.promptNameEntry(1);
  const before = events.submitScore.length;
  const input = q('.ui-end-nameentry .ui-name-input');
  input.value = '阿豆';
  const form = q('.ui-end-nameentry');
  const submitEv = new dom.window.Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(submitEv);
  assert.equal(events.submitScore.length, before + 1, 'onSubmitScore 未触发');
  assert.equal(events.submitScore[events.submitScore.length - 1], '阿豆', '上报名字不正确');
  assert.ok(form.classList.contains('is-hidden'), '提交后应隐藏录入表单');
});

test('名字为空时上报默认名字', () => {
  ui.promptNameEntry(1);
  const before = events.submitScore.length;
  const input = q('.ui-win-nameentry .ui-name-input');
  input.value = '   ';
  const form = q('.ui-win-nameentry');
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(events.submitScore.length, before + 1);
  assert.equal(events.submitScore[events.submitScore.length - 1], '小玩家', '空名字应回退到默认名');
});

test('clearRank 隐藏名次与录入表单', () => {
  ui.promptNameEntry(3);
  ui.clearRank();
  assert.ok(q('.ui-end-rank').classList.contains('is-hidden'), '名次未隐藏');
  assert.ok(q('.ui-end-nameentry').classList.contains('is-hidden'), '录入表单未隐藏');
});

test('renderLevelSelect 渲染选关按钮，点击触发 onSelectLevel', () => {
  ui.showStart();
  ui.renderLevelSelect(3, 1);
  const btns = root.querySelectorAll('.ui-level-select .ui-btn-level');
  assert.equal(btns.length, 3, '选关按钮数量不正确');
  assert.ok(btns[0].classList.contains('is-current'), '当前关应高亮');
  const before = events.selectLevel.length;
  click(btns[2]);
  assert.equal(events.selectLevel.length, before + 1, 'onSelectLevel 未触发');
  assert.equal(events.selectLevel[events.selectLevel.length - 1], 3, '选关序号不正确');
});

test('胜利界面再来一局按钮触发 onRestart 回调', () => {
  const before = events.restart;
  click(q('.ui-win-restart-btn'));
  assert.equal(events.restart, before + 1, '胜利界面 onRestart 未触发');
});

test('destroy 后从 DOM 移除', () => {
  ui.destroy();
  assert.equal(root.querySelector('.game-ui'), null, 'destroy 未移除 DOM');
});

console.log(`\n全部通过：${passed} 项断言组。`);
