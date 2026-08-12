// 玩法可调参数集中于此，便于调平衡与测试注入。
// 所有距离单位为「逻辑/CSS 像素」，时间单位为「秒」，与引擎 GameLoop 的 dt 一致。

/** 默认逻辑世界尺寸（集成层可按画布尺寸覆盖）。 */
export const DEFAULT_WORLD = Object.freeze({
  width: 800,
  height: 450,
  /** 地面线到画布底部的高度（角色/地面障碍站立其上）。 */
  groundHeight: 60,
});

/** 玩家角色参数。 */
export const PLAYER = Object.freeze({
  /** 角色固定的横向位置（左上角 x）。 */
  x: 120,
  width: 48,
  height: 48,
  /** 重力加速度（像素/秒²，向下为正）。 */
  gravity: 2000,
  /** 起跳初速度（像素/秒，向上，取正值）。 */
  jumpVelocity: 760,
  /** 上/下键自由微调纵向位置的速度（像素/秒），用于非跳跃式的上下躲避。 */
  verticalSpeed: 420,
  /** 按住「下」时的快速下压速度（像素/秒，向下为正），比 verticalSpeed 更快。 */
  fastFallSpeed: 680,
});

/** 障碍生成与难度递增参数。 */
export const OBSTACLE = Object.freeze({
  minWidth: 30,
  maxWidth: 60,
  minHeight: 36,
  maxHeight: 90,
  /** 初始向左移动速度（像素/秒）。 */
  baseSpeed: 260,
  /** 每存活 1 秒速度增量（像素/秒/秒），实现「越来越快」。 */
  speedGrowthPerSec: 14,
  /** 速度上限。 */
  maxSpeed: 900,
  /** 初始生成间隔（秒）。 */
  baseInterval: 1.4,
  /** 每存活 1 秒生成间隔的衰减量（秒/秒），实现「越来越密」。 */
  intervalDecayPerSec: 0.03,
  /** 生成间隔下限（秒）。 */
  minInterval: 0.5,
});

/** 计分参数。 */
export const SCORE = Object.freeze({
  /** 每存活 1 秒累加的分数。 */
  pointsPerSecond: 10,
  /** 每成功躲过（越过）1 个障碍额外奖励的分数。 */
  pointsPerDodge: 50,
});

/**
 * 关卡表：在既有无限跑酷难度参数（OBSTACLE）之上叠加「1-3 关」编排。
 *
 * 每关只声明需要覆盖的难度字段（difficulty），运行时与 OBSTACLE 合并，
 * 未覆盖的字段（如 maxSpeed / intervalDecayPerSec / 障碍尺寸）沿用默认。
 * 通关目标二选一（也可并存，满足其一即通关）：
 *  - targetScore：累计分数达到阈值（分数跨关保留，故阈值逐关递增）；
 *  - targetTime ：在「当前关」内的存活时长（秒）达到阈值（切关后归零）。
 *
 * 关卡难度逐关递增：更快的初速、更强的加速、更短更密的生成间隔。
 * 末关通关即判定胜利（WIN）。纯数据，无任何 DOM/音频/UI 依赖。
 */
export const LEVELS = Object.freeze([
  Object.freeze({
    id: 1,
    name: '第 1 关',
    difficulty: Object.freeze({
      baseSpeed: 220,
      speedGrowthPerSec: 8,
      baseInterval: 1.6,
      minInterval: 0.8,
    }),
    /** 累计分数达到 200 通关。 */
    targetScore: 200,
  }),
  Object.freeze({
    id: 2,
    name: '第 2 关',
    difficulty: Object.freeze({
      baseSpeed: 300,
      speedGrowthPerSec: 14,
      baseInterval: 1.3,
      minInterval: 0.6,
    }),
    /** 累计分数达到 500 通关。 */
    targetScore: 500,
  }),
  Object.freeze({
    id: 3,
    name: '第 3 关',
    difficulty: Object.freeze({
      baseSpeed: 380,
      speedGrowthPerSec: 20,
      baseInterval: 1.0,
      minInterval: 0.45,
    }),
    /** 累计分数达到 900 通关；末关通关即胜利。 */
    targetScore: 900,
  }),
]);
