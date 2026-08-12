// LevelSystem：关卡编排（纯逻辑，零 DOM/音频/UI 依赖）。
//
// 职责：
//  - 持有关卡表（默认 config.js 的 LEVELS，1-3 关），维护当前关索引；
//  - 对外以 1-based 关卡序号（currentLevel）与总关数（totalLevels）表达进度；
//  - 提供「本关通关目标时长」goalSeconds 与「按关合并出的 ObstacleSpawner 覆盖配置」；
//  - 基于本关内存活时长判定「本关达成」，并推进到下一关或判定「全部通关」；
//  - reset() 归零到第 1 关，内存中无跨局残留。
//
// 本模块只做关卡状态与难度参数编排，不触碰计分/障碍对象本身——计分沿用既有
// ScoreSystem，障碍难度由 Game 把 obstacleConfig() 覆盖到 ObstacleSpawner。

import { LEVELS, OBSTACLE } from './config.js';

export class LevelSystem {
  /**
   * @param {ReadonlyArray<Object>} [levels] 关卡表（默认 config.js 的 LEVELS）。
   * @param {Object} [baseObstacle] 基础障碍难度（默认 config.js 的 OBSTACLE），
   *   各关 difficulty 在其上做覆盖。
   */
  constructor(levels = LEVELS, baseObstacle = OBSTACLE) {
    if (!Array.isArray(levels) || levels.length === 0) {
      throw new Error('LevelSystem: 关卡表不能为空');
    }
    this.levels = levels;
    this.baseObstacle = baseObstacle;
    /** 当前关索引（0-based，内部使用）。 */
    this._index = 0;
  }

  /** 总关卡数。 */
  get totalLevels() {
    return this.levels.length;
  }

  /** 当前关卡序号（1-based，对外语义）。 */
  get currentLevel() {
    return this._index + 1;
  }

  /** 当前关卡定义对象（含 id/name/goalSeconds/difficulty）。 */
  current() {
    return this.levels[this._index];
  }

  /** 当前关「通关目标存活时长」（秒）。 */
  get goalSeconds() {
    return this.current().goalSeconds;
  }

  /**
   * 当前关应用到 ObstacleSpawner 的完整难度配置：基础 OBSTACLE 与本关 difficulty 合并。
   * 返回冻结的新对象，不修改基础配置。
   * @returns {Object}
   */
  obstacleConfig() {
    return Object.freeze({ ...this.baseObstacle, ...(this.current().difficulty || {}) });
  }

  /** 是否已是最后一关。 */
  isLastLevel() {
    return this._index >= this.totalLevels - 1;
  }

  /**
   * 依据「本关内已存活时长」判定本关是否达成通关目标。
   * @param {number} levelTime 本关内累计存活时长（秒）。
   * @returns {boolean}
   */
  isCleared(levelTime) {
    return levelTime >= this.goalSeconds;
  }

  /**
   * 推进到下一关。
   * @returns {boolean} 成功推进返回 true；已在最后一关（无法推进 → 全部通关）返回 false。
   */
  advance() {
    if (this.isLastLevel()) return false;
    this._index += 1;
    return true;
  }

  /** 归零到第 1 关，用于开局/重开，确保无跨局残留。 */
  reset() {
    this._index = 0;
  }
}

export default LevelSystem;
