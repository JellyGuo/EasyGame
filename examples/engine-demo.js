// 引擎自测示例：把 Renderer / GameLoop / Input 接线成一个最小闭环——
// 一个方块随方向键（或 WASD）移动、空格切换颜色、鼠标点击在画布上放置目标点。
// 本示例仅用于验证引擎接口，不含正式玩法。

import { Renderer, GameLoop, Input } from '../src/engine/index.js';

const canvas = document.getElementById('demo-canvas');

const renderer = new Renderer(canvas, { background: '#bfe9ff', autoResize: true });
const input = new Input({ target: window, canvas });
input.attach();

// 方块状态（坐标以 CSS 像素计）。
const box = {
  x: renderer.width / 2 - 24,
  y: renderer.height / 2 - 24,
  w: 48,
  h: 48,
  speed: 320, // 像素/秒
  colorIndex: 0,
};
const COLORS = ['#ff5a5f', '#ffb400', '#2ec4b6', '#7b61ff', '#00a8e8'];

// 鼠标点击放置的目标点。
let target = null;

function update(dt) {
  // 键盘方向移动。
  if (input.left) box.x -= box.speed * dt;
  if (input.right) box.x += box.speed * dt;
  if (input.up) box.y -= box.speed * dt;
  if (input.down) box.y += box.speed * dt;

  // 空格切换颜色（边沿触发，避免按住连切）。
  if (input.justPressed('Space')) {
    box.colorIndex = (box.colorIndex + 1) % COLORS.length;
  }

  // 鼠标点击放置目标点。
  if (input.mouse.clicked) {
    target = { x: input.mouse.x, y: input.mouse.y };
  }

  // 边界约束。
  box.x = Math.max(0, Math.min(renderer.width - box.w, box.x));
  box.y = Math.max(0, Math.min(renderer.height - box.h, box.y));

  // 帧末清理输入边沿状态。
  input.update();
}

function render() {
  renderer.clear();

  // 目标点（点击位置）。
  if (target) {
    renderer.drawRect(target.x - 6, target.y - 6, 12, 12, '#0e1630');
  }

  // 可移动方块。
  renderer.drawRect(box.x, box.y, box.w, box.h, COLORS[box.colorIndex]);

  // HUD 文本 + 帧率，验证 drawText 与稳定帧率。
  renderer.drawText(
    `FPS ${Math.round(loop.fps)}  ·  (${Math.round(box.x)}, ${Math.round(box.y)})`,
    12,
    12,
    { font: '16px system-ui, sans-serif', color: '#0e1630' }
  );
}

const loop = new GameLoop({ update, render, fixedStep: 1 / 60 });
loop.start();

// 便于在浏览器控制台手动验证 start/stop/pause。
window.__engineDemo = { renderer, input, loop, box };
