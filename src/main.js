// 集成装配（#4）：把引擎 / 玩法 / 音频 / UI / 排行榜 / 美术资源接线为完整可玩游戏。
//
// 数据流：
//   Input ──readIntent──▶ Game.update(dt, intent) ──onEvent──▶ Audio / UI
//                                     │                          │
//                                     │                          └─ 结束/胜利：Leaderboard 入榜判定 + 榜单渲染
//                                     └──getSnapshot / 内部实体──▶ Renderer 绘制
//
// 本文件是唯一「知道所有模块」的地方；各子模块彼此零硬依赖，仅通过此处接线。
// 关卡（LevelSystem）、计分（ScoreSystem）、排行榜（Leaderboard）、界面（GameUI）
// 的内部逻辑均归各自子模块所有，集成层只做实例化、事件路由与每帧快照同步。

import './style.css';
import './ui/ui.css';

import { Renderer, GameLoop, Input } from './engine/index.js';
import { Game, GameState, readIntent } from './game/index.js';
import { DEFAULT_WORLD, LEVELS } from './game/config.js';
import { createAudio, SFX } from './audio/index.js';
import { GameUI } from './ui/index.js';
import { createLeaderboard } from './leaderboard/index.js';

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
/* 引擎 / 玩法 / 音频 / UI / 排行榜 实例化与接线                          */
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

// 排行榜：独立数据层，基于 localStorage 持久化 Top-10；存储不可用/损坏时其内部
// 自动降级为纯内存数组（不抛出），集成层无需关心具体存储实现。
const leaderboard = createLeaderboard();

// 起始关卡索引（0-based）；可选选关会更新它，默认从第 1 关开始。
let startLevel = 0;
// 本局待入榜的最终分数（win/gameover 时暂存，名字录入提交时使用）。
let pendingScore = 0;

/**
 * 预估某分数入榜后的名次（1-based），与 Leaderboard.submit 的插入规则一致：
 * 落在第一个「严格更低分」之前，故并列同分时排在既有记录之后。
 * 用于在名字录入前就向玩家展示「你将排第几名」。
 */
function prospectiveRank(score) {
  const top = leaderboard.getTop();
  let i = top.findIndex((e) => e.score < score);
  if (i === -1) i = top.length;
  return i + 1;
}

/**
 * 单局结束（胜利或失败）后的入榜与榜单展示：
 *  1) 先把当前榜单渲染到结束/胜利界面（无论是否入榜都展示榜单）；
 *  2) 若本局分数达标则展示预估名次并请求录入名字（提交经 onSubmitScore 落库）。
 * @param {number} score 本局最终总分
 */
function handleRoundEnd(score) {
  pendingScore = Number(score) || 0;
  ui.renderLeaderboard(leaderboard.getTop());
  if (leaderboard.qualifies(pendingScore)) {
    ui.promptNameEntry(prospectiveRank(pendingScore));
  }
}

// 玩法：固定逻辑世界；通过 onEvent 把语义事件联动到音频、UI 与排行榜。
// 玩法层自身零 DOM/音频/UI/存储依赖，仅发出语义事件，全部副作用在此接线。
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
      case 'levelclear': {
        // 过关过场：短暂提示「第 N 关 过关！」并复用得分音效；HUD 仍在背后，
        // 下一关已由玩法层自动切换，集成层只负责过场提示与音效。
        audio.play(SFX.SCORE);
        const cleared = payload?.level ?? game.currentLevel;
        ui.showLevelClear(`第 ${cleared} 关 过关！`, 1200);
        break;
      }
      case 'win':
        // 通关末关：停 BGM，展示胜利界面与本局总分，再做入榜判定与榜单展示。
        audio.stopBGM();
        ui.showWin(payload?.score ?? game.currentScore);
        handleRoundEnd(payload?.score ?? game.currentScore);
        break;
      case 'gameover':
        // 碰撞失败：命中音效 + 停 BGM，展示结束界面与本局得分，再做入榜判定与榜单展示。
        audio.play(SFX.HIT);
        audio.stopBGM();
        ui.showEnd(payload?.score ?? game.currentScore);
        handleRoundEnd(payload?.score ?? game.currentScore);
        break;
      default:
        break;
    }
  },
});

// UI：覆盖在画布之上；按钮/表单回调驱动玩法、音频与排行榜。
const ui = new GameUI({
  root: container,
  onStart: () => {
    ui.clearRank();          // 清理上一局的名次/录入状态。
    game.start(startLevel);  // 就绪→进行中，从选定起始关开始，分数与关卡归零。
    ui.showHUD();
  },
  onRestart: () => {
    ui.clearRank();           // 清理上一局的名次/录入状态。
    game.restart(startLevel); // 结束→重开，分数与关卡清零、无跨局残留。
    ui.showHUD();
  },
  onToggleMute: (muted) => {
    audio.setMuted(muted); // 静音开关即时联动全局音频。
  },
  onSelectLevel: (levelNumber) => {
    // 选关（1-based）→ 记录起始关索引（0-based）并高亮选中项。
    startLevel = Math.max(0, (Number(levelNumber) || 1) - 1);
    ui.renderLevelSelect(game.levelTotal, startLevel + 1);
  },
  // 入榜名字录入提交：落库后回填真实名次并刷新榜单展示。
  onSubmitScore: (name) => {
    const rank = leaderboard.submit(name, pendingScore); // 数据落库归排行榜模块。
    if (rank != null) ui.promptNameEntry(rank);          // 以真实名次高亮本局所在行。
    ui.renderLeaderboard(leaderboard.getTop());          // 用最新榜单刷新展示。
  },
});
ui.showStart();
ui.setMuted(audio.muted);
ui.showLevel(1, game.levelTotal);                      // 初始化 HUD 关卡文案。
ui.renderLevelSelect(game.levelTotal, startLevel + 1); // 开始界面渲染选关入口。
ui.renderLeaderboard(leaderboard.getTop());            // 预渲染既有榜单（结束/胜利界面即刻可见）。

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

  // 每帧同步 HUD 分数与关卡进度快照。
  ui.setScore(game.currentScore);
  syncLevelHUD();
}

/** 同步 HUD 的「第 X/Y 关」与当前关目标进度（基于累计分数占当前关分数区间的比例）。 */
function syncLevelHUD() {
  const idx = game.levels.index;
  const lv = game.levels.current();
  const prevTarget =
    idx > 0 && typeof LEVELS[idx - 1]?.targetScore === 'number'
      ? LEVELS[idx - 1].targetScore
      : 0;
  const curTarget = typeof lv?.targetScore === 'number' ? lv.targetScore : null;
  let progress;
  if (curTarget != null && curTarget > prevTarget) {
    progress = (game.currentScore - prevTarget) / (curTarget - prevTarget);
  }
  ui.showLevel(game.currentLevel, game.levelTotal, progress);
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
  window.__easygame = { game, audio, ui, leaderboard, renderer, loop, input, images };
}
