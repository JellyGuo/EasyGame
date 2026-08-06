// Player：玩家角色实体。
//
// 玩法为横向跑酷躲避——角色横向位置固定（x 不变），玩家通过：
//  - 跳跃（重力模型：起跳后受重力回落，落地即可再次起跳）；
//  - 上/下键微调纵向位置（在世界纵向范围内自由移动，用于非跳跃式躲避）；
//  - 按住「下」时加速下落（快速回到地面躲避高处障碍）。
//
// 本实体是纯逻辑对象：只用数值与注入的 intent 推进，不引用引擎/DOM/音频/UI。
// 渲染由外部拿到其 AABB（x/y/width/height）后自行绘制。

import { PLAYER } from './config.js';

/**
 * @typedef {Object} PlayerIntent 一帧的玩家意图（由输入适配层归一化得到）。
 * @property {boolean} [jump]  是否触发起跳（边沿事件：本帧刚按下跳/上）。
 * @property {boolean} [up]    是否按住「上」（持续纵向上移）。
 * @property {boolean} [down]  是否按住「下」（持续纵向下移 / 快速下落）。
 */

export class Player {
  /**
   * @param {Object} [config] 玩家参数（默认取 config.js 的 PLAYER）。
   * @param {Object} bounds 世界边界信息。
   * @param {number} bounds.groundY 地面线的 y（角色底边不得低于此值）。
   * @param {number} bounds.topY    可移动区域顶边 y（默认 0）。
   */
  constructor(config = PLAYER, bounds = { groundY: 390, topY: 0 }) {
    this.config = config;
    this.groundY = bounds.groundY;
    this.topY = bounds.topY ?? 0;

    this.width = config.width;
    this.height = config.height;
    this.x = config.x;

    // 纵向状态。
    this.y = this.groundY - this.height; // 初始站在地面上。
    this.vy = 0;
    this.onGround = true;
  }

  /** 角色底边所在 y。 */
  get bottom() {
    return this.y + this.height;
  }

  /** 触发一次起跳（仅在地面时有效）。 */
  jump() {
    if (this.onGround) {
      this.vy = -this.config.jumpVelocity;
      this.onGround = false;
      return true;
    }
    return false;
  }

  /**
   * 推进一帧物理。
   *
   * 纵向模型（重力 + 直控速度，二者协调而非叠加冲突）：
   *  - 本帧触发起跳（jump 边沿）时，施加向上的起跳冲量，本帧不再被上下键覆盖，
   *    随后由重力自然回落，形成经典跳跃弧线；
   *  - 未起跳时，按住「上」/「下」直接设定纵向速度（覆盖重力），实现自由上下
   *    微调/悬停躲避；「下」用更大的速度实现快速下压；
   *  - 上下键都未按时，施加重力（自由落体 / 跳跃回落）。
   * @param {number} dt 帧时长（秒）。
   * @param {PlayerIntent} [intent] 本帧意图。
   */
  update(dt, intent = {}) {
    const c = this.config;

    // 起跳（边沿触发，仅地面有效）。
    const jumped = intent.jump ? this.jump() : false;

    if (!jumped) {
      if (intent.up && !intent.down) {
        // 持续上升（直控速度，覆盖重力）。
        this.vy = -c.verticalSpeed;
      } else if (intent.down && !intent.up) {
        // 快速下压（直控速度）。
        this.vy = c.fastFallSpeed;
      } else {
        // 自由落体 / 跳跃回落。
        this.vy += c.gravity * dt;
      }
    }

    this.y += this.vy * dt;

    // 地面约束。
    const maxY = this.groundY - this.height;
    if (this.y >= maxY) {
      this.y = maxY;
      this.vy = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    // 顶部约束（不冲出世界上边界）。
    if (this.y < this.topY) {
      this.y = this.topY;
      if (this.vy < 0) this.vy = 0;
    }
  }

  /** 返回参与碰撞的 AABB（左上角 + 宽高）。 */
  getBox() {
    return { x: this.x, y: this.y, width: this.width, height: this.height };
  }

  /** 复位到初始（站地、静止），用于开局/重开，无跨局残留。 */
  reset() {
    this.y = this.groundY - this.height;
    this.vy = 0;
    this.onGround = true;
  }
}

export default Player;
