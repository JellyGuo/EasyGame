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
 * 关卡表（1-3 关，逐关变难）。
 *
 * 每关包含：
 *  - id/name：序号与展示名（纯数据，不含 UI 依赖）；
 *  - goalSeconds：本关「通关目标存活时长」（秒）——在本关内存活满该时长即视为通关；
 *  - difficulty：对 OBSTACLE 难度参数的「覆盖子集」（baseSpeed/speedGrowthPerSec/
 *    baseInterval/minInterval 等）。应用某关时与基础 OBSTACLE 合并，未覆盖的字段沿用基础值。
 *
 * 说明：本表只新增关卡编排数据，PLAYER/OBSTACLE/SCORE 既有参数保持不变；
 * OBSTACLE 仍作为「基础难度」，各关 difficulty 在其上做覆盖。
 */
export const LEVELS = Object.freeze([
  Object.freeze({
    id: 1,
    name: '第 1 关',
    goalSeconds: 20,
    difficulty: Object.freeze({
      baseSpeed: 220,
      speedGrowthPerSec: 8,
      baseInterval: 1.6,
      minInterval: 0.7,
    }),
  }),
  Object.freeze({
    id: 2,
    name: '第 2 关',
    goalSeconds: 25,
    difficulty: Object.freeze({
      baseSpeed: 290,
      speedGrowthPerSec: 12,
      baseInterval: 1.3,
      minInterval: 0.55,
    }),
  }),
  Object.freeze({
    id: 3,
    name: '第 3 关',
    goalSeconds: 30,
    difficulty: Object.freeze({
      baseSpeed: 360,
      speedGrowthPerSec: 18,
      baseInterval: 1.1,
      minInterval: 0.45,
    }),
  }),
]);
