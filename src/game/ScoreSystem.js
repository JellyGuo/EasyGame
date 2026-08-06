// ScoreSystem：分数系统。
//
// 分数由两部分实时累加：
//  - 存活时间：每秒 pointsPerSecond 分（以浮点累计，对外取整展示）；
//  - 躲过障碍：每成功越过 1 个障碍额外 pointsPerDodge 分。
//
// 分数仅存在于内存中，reset 归零；本模块不做任何持久化（不写 localStorage）。

import { SCORE } from './config.js';

export class ScoreSystem {
  /** @param {Object} [config] 计分参数（默认 config.js 的 SCORE）。 */
  constructor(config = SCORE) {
    this.config = config;
    /** 内部以浮点累计，避免每帧取整造成的增长停滞。 */
    this._raw = 0;
  }

  /** 对外分数（整数）。 */
  get value() {
    return Math.floor(this._raw);
  }

  /**
   * 推进一帧计分。
   * @param {number} dt 帧时长（秒）。
   * @param {number} [dodged=0] 本帧新越过的障碍数。
   */
  update(dt, dodged = 0) {
    this._raw += this.config.pointsPerSecond * dt;
    if (dodged > 0) {
      this._raw += this.config.pointsPerDodge * dodged;
    }
  }

  /** 分数归零，用于开局/重开。 */
  reset() {
    this._raw = 0;
  }
}

export default ScoreSystem;
