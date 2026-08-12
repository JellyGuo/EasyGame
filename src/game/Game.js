// Game：单局生命周期状态机 + 玩法编排。
//
// 状态：READY（就绪）→ PLAYING（进行中）→ GAMEOVER（结束）。
//  - start()/PLAYING：从零开始，驱动角色、障碍生成、计分；
//  - 每帧碰撞检测：角色与任一障碍 AABB 相交即转入 GAMEOVER；
//  - restart()：重置全部子系统，分数归零、障碍清空、难度回落，
//    内存中无任何跨局残留；本模块不做任何持久化（不使用 localStorage）。
//
// 依赖边界：核心 update(dt, intent) 为纯逻辑，只依赖数值与注入的 intent，
// 不直接操作 DOM/音频/UI。可选的 draw(renderer) 仅调用引擎 Renderer 的公开
// 绘制原语（clear/drawRect/drawText），符合「仅依赖引擎接口」。
// 输入经 readIntent(input) 从引擎 Input 归一化为 intent，耦合被隔离为薄适配层。

import { DEFAULT_WORLD, PLAYER, OBSTACLE, LEVELS } from './config.js';
import { Player } from './Player.js';
import { ObstacleSpawner } from './ObstacleSpawner.js';
import { ScoreSystem } from './ScoreSystem.js';
import { LevelSystem } from './LevelSystem.js';
import { intersects, firstHit } from './aabb.js';

/** 单局状态枚举。 */
export const GameState = Object.freeze({
  READY: 'ready',
  PLAYING: 'playing',
  GAMEOVER: 'gameover',
  /** 通关末关：胜利结束态。 */
  WIN: 'win',
});

/**
 * 把引擎 Input（或任何具备同名属性/方法的对象）归一化为一帧玩家意图。
 * 跳跃为边沿事件（空格/上/W 刚按下）；上/下为持续按住状态。
 * 以 duck-typing 读取，不 import 引擎，保持玩法层零硬依赖。
 * @param {Object} input 引擎 Input 实例。
 * @returns {import('./Player.js').PlayerIntent}
 */
export function readIntent(input) {
  if (!input) return {};
  const jp = typeof input.justPressed === 'function' ? input.justPressed.bind(input) : () => false;
  const jump = jp('Space') || jp('ArrowUp') || jp('KeyW');
  return {
    jump: !!jump,
    up: !!input.up,
    down: !!input.down,
  };
}

export class Game {
  /**
   * @param {Object} [opts]
   * @param {Object} [opts.world]  世界尺寸（默认 config.js 的 DEFAULT_WORLD）。
   * @param {() => number} [opts.rng] 注入随机源（确定性测试用）。
   * @param {Array<Object>} [opts.levels] 关卡表（默认 config.js 的 LEVELS）。
   * @param {number} [opts.startLevel=0] 起始关卡索引（0-based）。
   * @param {(event:string, payload?:any)=>void} [opts.onEvent] 事件回调
   *   （'start' | 'jump' | 'score' | 'levelclear' | 'win' | 'gameover'），
   *   供集成层联动音频/UI；本模块自身不触发音频/UI，仅发出语义事件。
   */
  constructor(opts = {}) {
    const world = opts.world ?? DEFAULT_WORLD;
    this.world = {
      width: world.width,
      height: world.height,
      groundHeight: world.groundHeight ?? DEFAULT_WORLD.groundHeight,
    };
    this.groundY = this.world.height - this.world.groundHeight;
    this.rng = opts.rng ?? Math.random;
    this.onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : null;

    this.player = new Player(PLAYER, { groundY: this.groundY, topY: 0 });
    this.spawner = new ObstacleSpawner({
      worldWidth: this.world.width,
      groundY: this.groundY,
      playerX: this.player.x,
      rng: this.rng,
    });
    this.score = new ScoreSystem();
    this.levels = new LevelSystem(opts.levels ?? LEVELS, opts.startLevel ?? 0);

    this.state = GameState.READY;
    /** 本局累计存活时长（秒，跨关不清零）。 */
    this.time = 0;
    /** 当前关内的存活时长（秒，切关后归零），用于 targetTime 通关判定。 */
    this.levelTime = 0;
  }

  /** 便捷布尔。 */
  get isPlaying() {
    return this.state === GameState.PLAYING;
  }
  get isOver() {
    return this.state === GameState.GAMEOVER || this.state === GameState.WIN;
  }
  /** 是否胜利结束（通关末关）。 */
  get isWin() {
    return this.state === GameState.WIN;
  }

  /** 当前分数（整数）。 */
  get currentScore() {
    return this.score.value;
  }

  /** 当前关卡序号（1-based）。 */
  get currentLevel() {
    return this.levels.number;
  }
  /** 关卡总数。 */
  get levelTotal() {
    return this.levels.total;
  }

  _emit(event, payload) {
    if (this.onEvent) this.onEvent(event, payload);
  }

  /**
   * 按「当前关卡」的难度参数覆盖 ObstacleSpawner，并复位其难度进度/障碍。
   * 未在关卡 difficulty 中声明的字段沿用默认 OBSTACLE。
   */
  _applyLevelConfig() {
    const lv = this.levels.current();
    const overrides = (lv && lv.difficulty) || {};
    this.spawner.config = Object.freeze({ ...OBSTACLE, ...overrides });
    this.spawner.reset();
  }

  /** 把全部子系统复位到开局初始态（不改变 state）。 */
  _resetWorld() {
    this.player.reset();
    this.spawner.reset();
    this.score.reset();
    this.time = 0;
    this.levelTime = 0;
  }

  /**
   * 就绪→进行中：从起始关（默认第 1 关，或指定关）清零并开始新单局。
   * @param {number} [startLevel=0] 起始关卡索引（0-based）。
   */
  start(startLevel = 0) {
    this.levels.reset(startLevel);
    this._resetWorld();
    this._applyLevelConfig();
    this.state = GameState.PLAYING;
    this._emit('start', { level: this.levels.number, total: this.levels.total });
  }

  /**
   * 结束（或任意状态）→ 重新开始新单局，分数与关卡进度归零、无跨局残留。
   * @param {number} [startLevel=0] 起始关卡索引（0-based）。
   */
  restart(startLevel = 0) {
    this.start(startLevel);
  }

  /** 强制以「失败」结束本局（内部碰撞或外部调用）；仅在进行中生效。 */
  end() {
    if (this.state !== GameState.PLAYING) return;
    this.state = GameState.GAMEOVER;
    this._emit('gameover', { score: this.currentScore, level: this.levels.number });
  }

  /** 以「胜利」结束本局（通关末关）；仅在进行中生效。 */
  _win() {
    if (this.state !== GameState.PLAYING) return;
    this.state = GameState.WIN;
    this._emit('win', { score: this.currentScore, level: this.levels.number });
  }

  /**
   * 推进一帧。仅在 PLAYING 状态推进玩法；其余状态为无操作（幂等安全）。
   * @param {number} dt 帧时长（秒），来自引擎 GameLoop。
   * @param {import('./Player.js').PlayerIntent} [intent] 本帧玩家意图。
   */
  update(dt, intent = {}) {
    if (this.state !== GameState.PLAYING) return;
    if (!(dt > 0)) return;

    this.time += dt;
    this.levelTime += dt;

    // 角色物理。
    const wasOnGround = this.player.onGround;
    this.player.update(dt, intent);
    if (intent.jump && wasOnGround) this._emit('jump');

    // 障碍生成/移动/回收，返回本帧躲过数。
    const dodged = this.spawner.update(dt);

    // 计分（存活 + 躲避）。
    this.score.update(dt, dodged);
    if (dodged > 0) this._emit('score', { dodged, score: this.currentScore });

    // 关卡通关判定（基于累计分数或当前关存活时间）。
    if (this.levels.isCleared(this.currentScore, this.levelTime)) {
      if (this.levels.isLast()) {
        // 通关末关 → 胜利结束。
        this._win();
        return;
      }
      // 切换到下一关：保留累计分数，复位角色与障碍并按新关难度重开。
      const clearedNumber = this.levels.number;
      this.levels.advance();
      this.levelTime = 0;
      this.player.reset();
      this._applyLevelConfig();
      this._emit('levelclear', {
        level: clearedNumber,
        next: this.levels.number,
        total: this.levels.total,
        score: this.currentScore,
      });
      // 本帧障碍已随新关重置清空，跳过碰撞检测。
      return;
    }

    // 碰撞检测：角色与任一障碍 AABB 相交即以失败结束本局。
    const hit = firstHit(this.player.getBox(), this.spawner.getBoxes());
    if (hit) {
      this.end();
    }
  }

  /**
   * 返回本帧渲染快照（供集成/渲染层使用，避免直接触达内部对象）。
   * @returns {{state:string,score:number,time:number,ground:{y:number},
   *   player:{x:number,y:number,width:number,height:number,onGround:boolean},
   *   obstacles:Array<{x:number,y:number,width:number,height:number}>}}
   */
  getSnapshot() {
    return {
      state: this.state,
      score: this.currentScore,
      time: this.time,
      level: this.levels.number,
      levelTotal: this.levels.total,
      levelTime: this.levelTime,
      ground: { y: this.groundY },
      player: {
        x: this.player.x,
        y: this.player.y,
        width: this.player.width,
        height: this.player.height,
        onGround: this.player.onGround,
      },
      obstacles: this.spawner.getBoxes(),
    };
  }

  /**
   * 可选的占位渲染：仅使用引擎 Renderer 的公开原语绘制，便于未接入美术
   * 资源时自测「进行中可躲避 / 障碍逼近 / 计分」的闭环。集成层（#7）可用
   * 真实精灵替换此绘制。此方法不引用/不 import 引擎，纯 duck-typing 调用。
   * @param {Object} renderer 具备 clear/drawRect/drawText 的引擎渲染器。
   */
  draw(renderer) {
    if (!renderer) return;
    renderer.clear('#8fd3ff'); // 明亮天空底色。
    // 地面。
    renderer.drawRect(0, this.groundY, this.world.width, this.world.groundHeight, '#7ec850');
    // 障碍。
    for (const ob of this.spawner.obstacles) {
      renderer.drawRect(ob.x, ob.y, ob.width, ob.height, '#ff6b6b');
    }
    // 角色。
    const p = this.player;
    renderer.drawRect(p.x, p.y, p.width, p.height, '#ffd23f');
    // 分数。
    if (typeof renderer.drawText === 'function') {
      renderer.drawText(`分数 ${this.currentScore}`, 16, 12, {
        font: 'bold 24px sans-serif',
        color: '#22313f',
      });
    }
  }
}

// 便捷再导出，方便按需引用。
export { intersects, Player, ObstacleSpawner, ScoreSystem, LevelSystem };
export default Game;
