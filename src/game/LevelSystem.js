// LevelSystem：关卡编排的纯逻辑核心。
//
// 职责：
//  - 持有关卡表与「当前关卡索引」；
//  - 依据既有分数（累计）或当前关存活时间判定当前关是否通关（isCleared）；
//  - 推进到下一关（advance）、复位到起始关（reset）；
//  - 提供当前关卡数据与序号/总数访问器，供 Game/HUD 消费。
//
// 纯数据/逻辑对象：不引用引擎/DOM/音频/UI，不做任何持久化。
// 通关判定所需的分数与存活时间由外部（Game）注入，本模块不自行计时。

import { LEVELS } from './config.js';

export class LevelSystem {
  /**
   * @param {Array<Object>} [levels] 关卡表（默认 config.js 的 LEVELS）。
   *   每关形如 { id, name, difficulty:{...}, targetScore?, targetTime? }。
   * @param {number} [startIndex=0] 起始关卡索引（0-based）。
   */
  constructor(levels = LEVELS, startIndex = 0) {
    if (!Array.isArray(levels) || levels.length === 0) {
      throw new Error('LevelSystem 需要非空的关卡表');
    }
    this.levels = levels;
    this._start = this._clampIndex(startIndex);
    this._index = this._start;
  }

  /** 把任意输入夹到合法关卡索引范围。 */
  _clampIndex(i) {
    const n = this.levels.length;
    if (!Number.isFinite(i)) return 0;
    return Math.max(0, Math.min(n - 1, Math.floor(i)));
  }

  /** 当前关卡索引（0-based）。 */
  get index() {
    return this._index;
  }

  /** 关卡总数。 */
  get total() {
    return this.levels.length;
  }

  /** 当前关卡序号（1-based，供展示）。 */
  get number() {
    return this._index + 1;
  }

  /** 当前关卡数据对象。 */
  current() {
    return this.levels[this._index];
  }

  /** 是否已处于最后一关。 */
  isLast() {
    return this._index >= this.levels.length - 1;
  }

  /**
   * 判定当前关是否达成通关目标。满足 targetScore 或 targetTime 之一即通关；
   * 两者皆未声明时永不自动通关（返回 false）。
   * @param {number} [score=0]     累计分数（跨关保留）。
   * @param {number} [levelTime=0] 当前关内的存活时间（秒），切关后归零。
   * @returns {boolean}
   */
  isCleared(score = 0, levelTime = 0) {
    const lv = this.current();
    if (!lv) return false;
    if (typeof lv.targetScore === 'number' && score >= lv.targetScore) return true;
    if (typeof lv.targetTime === 'number' && levelTime >= lv.targetTime) return true;
    return false;
  }

  /**
   * 推进到下一关。已在末关则不推进。
   * @returns {Object|null} 推进后的当前关卡数据；已在末关时返回 null。
   */
  advance() {
    if (this.isLast()) return null;
    this._index += 1;
    return this.current();
  }

  /**
   * 复位到起始关（默认构造时的起始关；可传入新的起始关索引）。
   * @param {number} [startIndex] 新的起始关索引；省略则回到构造起始关。
   */
  reset(startIndex) {
    if (startIndex !== undefined) {
      this._start = this._clampIndex(startIndex);
    }
    this._index = this._start;
    return this.current();
  }
}

export default LevelSystem;
