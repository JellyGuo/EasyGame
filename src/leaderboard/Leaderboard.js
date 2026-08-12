// Leaderboard：本地 Top-N 排行榜（纯数据层，与 game/engine/DOM 解耦）。
//
// 职责：维护按分数降序排列的 Top-N 记录，每条形如 { name, score, ts }，
// 并把榜单持久化到注入的 storage（默认 localStorage，key 默认
// 'easygame.leaderboard'）。对外提供 getTop / qualifies / submit / clear。
//
// 容错约定（关键）：任何存储读写异常（无 localStorage、被禁用、配额超限、
// JSON 解析失败/数据损坏）都被吞掉并降级为「仅内存数组」，绝不向调用方抛出，
// 以免中断游戏流程。

/** 默认持久化键名。 */
export const DEFAULT_KEY = 'easygame.leaderboard';
/** 默认榜单上限（Top-10）。 */
export const DEFAULT_LIMIT = 10;

/**
 * 解析可用的 storage。
 * - 显式传入 options.storage（含 null）时以其为准；
 * - 未传入时尝试全局 localStorage；访问本身可能抛出（如被安全策略禁用），
 *   此时降级为 null（纯内存）。
 * @param {Object} options
 * @returns {Storage|null}
 */
function resolveStorage(options) {
  if (Object.prototype.hasOwnProperty.call(options, 'storage')) {
    return options.storage || null;
  }
  try {
    // 某些环境下即便存在 localStorage，访问其属性也可能抛异常。
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    /* 访问 localStorage 抛错 → 降级为内存 */
  }
  return null;
}

/** 判断是否为合法可比较的有限数值分数。 */
function isValidScore(score) {
  return typeof score === 'number' && Number.isFinite(score);
}

/**
 * 规范化一条记录；非法条目返回 null（用于加载时过滤脏数据）。
 * @param {any} raw
 * @returns {{name: string, score: number, ts: number}|null}
 */
function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!isValidScore(raw.score)) return null;
  const name = typeof raw.name === 'string' ? raw.name : String(raw.name ?? '');
  const ts = isValidScore(raw.ts) ? raw.ts : 0;
  return { name, score: raw.score, ts };
}

export class Leaderboard {
  /**
   * @param {Object} [options]
   * @param {Storage|null} [options.storage] 注入的存储（含 getItem/setItem/removeItem）。
   *   显式传 null 表示强制纯内存；不传则自动探测 localStorage。
   * @param {string} [options.key] 持久化键名。
   * @param {number} [options.limit] 榜单上限（Top-N）。
   * @param {() => number} [options.now] 时间戳来源（便于测试注入）。
   */
  constructor(options = {}) {
    const limit = Number.isInteger(options.limit) && options.limit > 0
      ? options.limit
      : DEFAULT_LIMIT;
    this.key = typeof options.key === 'string' ? options.key : DEFAULT_KEY;
    this.limit = limit;
    this._now = typeof options.now === 'function' ? options.now : () => Date.now();
    this._storage = resolveStorage(options);
    /** @type {{name: string, score: number, ts: number}[]} 始终按分数降序维护。 */
    this._entries = this._load();
  }

  /**
   * 从存储加载并规范化榜单；任何异常/损坏都降级为空数组，不抛出。
   * @returns {{name: string, score: number, ts: number}[]}
   */
  _load() {
    if (!this._storage) return [];
    let rawText;
    try {
      rawText = this._storage.getItem(this.key);
    } catch {
      return []; // 读取抛错 → 内存降级
    }
    if (rawText == null) return [];
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return []; // 解析失败（数据损坏）→ 内存降级
    }
    if (!Array.isArray(parsed)) return [];
    const cleaned = parsed
      .map(normalizeEntry)
      .filter((e) => e !== null);
    cleaned.sort((a, b) => b.score - a.score);
    return cleaned.slice(0, this.limit);
  }

  /** 持久化当前榜单；写入抛错（如配额超限）静默降级，不抛出。 */
  _save() {
    if (!this._storage) return;
    try {
      this._storage.setItem(this.key, JSON.stringify(this._entries));
    } catch {
      /* 写入失败 → 保持内存态即可，不中断调用方 */
    }
  }

  /**
   * 返回榜单前 n 名的拷贝（默认返回全部，最多 limit）。
   * 返回的是深拷贝，外部修改不会影响内部状态。
   * @param {number} [n]
   * @returns {{name: string, score: number, ts: number}[]}
   */
  getTop(n = this.limit) {
    const count = Number.isInteger(n) && n >= 0 ? n : this.limit;
    return this._entries.slice(0, count).map((e) => ({ ...e }));
  }

  /**
   * 判断给定分数是否达到入榜门槛（尚未真正写入）。
   * - 榜未满：任意合法分数都可入榜；
   * - 榜已满：必须严格高于当前最低分（并列最低不入榜）。
   * @param {number} score
   * @returns {boolean}
   */
  qualifies(score) {
    if (!isValidScore(score)) return false;
    if (this._entries.length < this.limit) return true;
    const lowest = this._entries[this._entries.length - 1];
    return score > lowest.score;
  }

  /**
   * 提交一条成绩：按分数降序插入并裁剪到上限。
   * 并列规则：与已有相同分数者，新记录排在其后（不抢占已有名次）。
   * @param {string} name
   * @param {number} score
   * @returns {number|null} 1-based 名次；未入榜（分数非法或被裁掉）返回 null。
   */
  submit(name, score) {
    if (!isValidScore(score)) return null;

    const entry = {
      name: typeof name === 'string' ? name : String(name ?? ''),
      score,
      ts: this._now(),
    };

    // 找到第一个「分数严格更低」的位置插入 → 相同分数排在既有记录之后。
    let index = this._entries.findIndex((e) => e.score < score);
    if (index === -1) index = this._entries.length;
    this._entries.splice(index, 0, entry);

    // 裁剪到上限。
    if (this._entries.length > this.limit) {
      this._entries.length = this.limit;
    }

    this._save();

    const rank = index + 1;
    // 插入位置已超出上限 → 实际已被裁掉，视为未入榜。
    return rank <= this.limit ? rank : null;
  }

  /** 清空榜单并从存储中移除；移除抛错静默降级。 */
  clear() {
    this._entries = [];
    if (!this._storage) return;
    try {
      if (typeof this._storage.removeItem === 'function') {
        this._storage.removeItem(this.key);
      } else {
        this._storage.setItem(this.key, JSON.stringify([]));
      }
    } catch {
      /* 移除失败 → 内存已清空即可 */
    }
  }
}

export default Leaderboard;
