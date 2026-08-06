// 集成装配（#7）：把引擎 / 玩法 / 音频 / UI / 美术资源接线为完整可玩游戏。
//
// 数据流：
//   Input ──readIntent──▶ Game.update(dt, intent) ──onEvent──▶ Audio / UI
//                                     │
//                                     └──getSnapshot / 内部实体──▶ Renderer 绘制
//
// 本文件是唯一「知道所有模块」的地方；各子模块彼此零硬依赖，仅通过此处接线。

import './style.css';
import './ui/ui.css';

import { Renderer, GameLoop, Input } from './engine/index.js';
import { Game, GameState, readIntent } from './game/index.js';
import { DEFAULT_WORLD } from './game/config.js';
import { createAudio, SFX } from './audio/index.js';
import { GameUI } from './ui/index.js';

// 站点基路径（Vite 注入，默认 '/'），用于拼接 public 下的静态资源。
const BASE = import.meta.env.BASE_URL || '/';

// 固定的逻辑世界尺寸（玩法坐标系）。渲染时按画布实际尺寸整体缩放到此世界，
// 保证不同屏幕下玩法手感一致。世界与容器同为 16:9，缩放为等比无变形。
const WORLD = {
  width: DEFAULT_WORLD.width,
  height: DEFAULT_WORLD.height,
  groundHeight: DEFAULT_WORLD.groundHeight,
};
const GROUND_Y = WORLD.height - WORLD.groundHeight;

/* ------------------------------------------------------------------ */
/* 资源加载                                                            */
/* ------------------------------------------------------------------ */

/** 加载一张图片，返回带 loaded 标记的元素（失败不阻塞游戏，退化为色块）。 */
function loadImage(src) {
  const img = new Image();
  img.src = BASE + src;
  return img;
}

const images = {
  sky: loadImage('assets/bg_sky.png'),
  ground: loadImage('assets/bg_ground_tile.png'),
  cloud: loadImage('assets/deco_cloud.png'),
  sun: loadImage('assets/deco_sun.png'),
  heroRun: loadImage('assets/hero_run.png'),
  heroJump: loadImage('assets/hero_jump.png'),
  obstacles: [
    loadImage('assets/obstacle_rock.png'),
    loadImage('assets/obstacle_mushroom.png'),
    loadImage('assets/obstacle_cactus.png'),
  ],
};

/** 图片是否已成功解码可绘制。 */
function ready(img) {
  return !!img && img.complete && img.naturalWidth > 0;
}

/** 依据障碍稳定 id 选取一种障碍精灵（同一障碍每帧一致）。 */
function obstacleSpriteFor(ob) {
  return images.obstacles[ob.id % images.obstacles.length];
}

/* ------------------------------------------------------------------ */
/* 引擎 / 玩法 / 音频 / UI 实例化与接线                                  */
/* ------------------------------------------------------------------ */

const canvas = document.getElementById('game-canvas');
const container = document.getElementById('game-container');

const renderer = new Renderer(canvas, { background: '#7FD8FF', autoResize: true });

const input = new Input({ target: window, canvas });
input.attach();

// 音频：首次用户交互（含开始按钮点击）后解锁并可播放，遵守自动播放策略。
const audio = createAudio({ basePath: BASE });
audio.unlock();
audio.load().catch((err) => {
  // 资源缺失/解码失败不应阻断游戏，仅记录。
  if (typeof console !== 'undefined') console.warn('音频加载失败，游戏将静默运行：', err);
});

// 玩法：固定逻辑世界；通过 onEvent 把语义事件联动到音频与 UI。
const game = new Game({
  world: WORLD,
  onEvent(event, payload) {
    switch (event) {
      case 'start':
        audio.playBGM(); // 开局播放循环 BGM（首次交互后自动解锁）。
        break;
      case 'jump':
        audio.play(SFX.JUMP);
        break;
      case 'score':
        audio.play(SFX.SCORE);
        break;
      case 'gameover':
        audio.play(SFX.HIT);
        audio.stopBGM();
        ui.showEnd(payload?.score ?? game.currentScore); // 结束界面显示本局得分。
        break;
      default:
        break;
    }
  },
});

// UI：覆盖在画布之上；按钮回调驱动玩法与音频。
const ui = new GameUI({
  root: container,
  onStart: () => {
    game.start();      // 就绪→进行中，分数归零。
    ui.showHUD();
  },
  onRestart: () => {
    game.restart();    // 结束→重开，分数清零、无跨局残留。
    ui.showHUD();
  },
  onToggleMute: (muted) => {
    audio.setMuted(muted); // 静音开关即时联动全局音频。
  },
});
ui.showStart();
ui.setMuted(audio.muted);

/* ------------------------------------------------------------------ */
/* 背景滚动状态                                                        */
/* ------------------------------------------------------------------ */

let groundScroll = 0; // 地面横向滚动偏移（像素，世界坐标）。
let skyScroll = 0;    // 天空/云的缓慢视差偏移。

/* ------------------------------------------------------------------ */
/* 主循环                                                              */
/* ------------------------------------------------------------------ */

function update(dt) {
  const intent = readIntent(input);
  game.update(dt, intent);

  // 进行中推进背景滚动，速度跟随当前障碍速度，强化「加速」观感。
  if (game.state === GameState.PLAYING) {
    const speed = game.spawner.currentSpeed();
    groundScroll = (groundScroll + speed * dt) % WORLD.width;
    skyScroll = (skyScroll + speed * 0.2 * dt) % WORLD.width;
  }

  // 每帧同步 HUD 分数。
  ui.setScore(game.currentScore);
}

function drawGround(ctx) {
  const tileW = 128;
  const start = -(groundScroll % tileW);
  if (ready(images.ground)) {
    for (let x = start; x < WORLD.width; x += tileW) {
      ctx.drawImage(images.ground, x, GROUND_Y, tileW, WORLD.groundHeight);
    }
  } else {
    ctx.fillStyle = '#78D65A';
    ctx.fillRect(0, GROUND_Y, WORLD.width, WORLD.groundHeight);
  }
}

function drawBackground(ctx) {
  // 天空底层（铺满世界）。
  if (ready(images.sky)) {
    ctx.drawImage(images.sky, 0, 0, WORLD.width, WORLD.height);
  } else {
    ctx.fillStyle = '#7FD8FF';
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  }
  // 太阳点缀（右上角，静态）。
  if (ready(images.sun)) {
    ctx.drawImage(images.sun, WORLD.width - 110, 16, 90, 90);
  }
  // 云（缓慢视差，两朵循环）。
  if (ready(images.cloud)) {
    const cloudW = 140;
    const cloudH = 78;
    const gap = WORLD.width / 2;
    for (let i = 0; i < 2; i++) {
      let x = (i * gap - skyScroll) % WORLD.width;
      if (x < -cloudW) x += WORLD.width;
      ctx.drawImage(images.cloud, x, 40 + i * 30, cloudW, cloudH);
    }
  }
}

function render() {
  const { ctx, dpr } = renderer;
  const sx = renderer.width / WORLD.width;
  const sy = renderer.height / WORLD.height;

  // 先以 DPR 变换清屏（覆盖整块画布）。
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, renderer.width, renderer.height);

  // 切换到「世界坐标」变换：DPR × 世界→画布缩放。
  ctx.setTransform(dpr * sx, 0, 0, dpr * sy, 0, 0);

  drawBackground(ctx);
  drawGround(ctx);

  // 障碍。
  for (const ob of game.spawner.obstacles) {
    const img = obstacleSpriteFor(ob);
    if (ready(img)) {
      ctx.drawImage(img, ob.x, ob.y, ob.width, ob.height);
    } else {
      ctx.fillStyle = '#FF5D5D';
      ctx.fillRect(ob.x, ob.y, ob.width, ob.height);
    }
  }

  // 主角：地面用奔跑帧，腾空用跳跃帧。
  const p = game.player;
  const heroImg = p.onGround ? images.heroRun : images.heroJump;
  if (ready(heroImg)) {
    ctx.drawImage(heroImg, p.x, p.y, p.width, p.height);
  } else {
    ctx.fillStyle = '#FF8A3D';
    ctx.fillRect(p.x, p.y, p.width, p.height);
  }

  // 复位变换，帧末清理输入边沿状态（justPressed/点击）。
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  input.update();
}

const loop = new GameLoop({ update, render });
loop.start();

// 便于调试与自测：暴露句柄到全局（不影响生产逻辑）。
if (typeof window !== 'undefined') {
  window.__easygame = { game, audio, ui, renderer, loop, input, images };
}
