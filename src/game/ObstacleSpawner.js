// ObstacleSpawner：障碍物生成器与管理器。
//
// 职责：
//  - 按「随存活时间递减的间隔」在世界右侧生成障碍（越来越密）；
//  - 以「随存活时间递增的速度」驱动全部障碍向左移动（越来越快）；
//  - 障碍完全移出左边界后回收（从活动列表移除），避免内存无限增长；
//  - 统计被玩家越过的障碍数量，供计分系统奖励。
//
// 随机性通过注入 rng（默认 Math.random）实现，便于测试确定性。
// 纯逻辑对象，不引用引擎/DOM。

import { OBSTACLE } from './config.js';
import { Obstacle } from './Obstacle.js';

export class ObstacleSpawner {
  /**
   * @param {Object} opts
   * @param {number} opts.worldWidth  世界宽度（右边界，障碍在此处生成）。
   * @param {number} opts.groundY     地面线 y（地面障碍的底边贴此）。
   * @param {number} opts.playerX     角色左边界 x（用于判定「越过」）。
   * @param {Object} [opts.config]    障碍参数（默认 config.js 的 OBSTACLE）。
   * @param {() => number} [opts.rng] 返回 [0,1) 的随机源（可注入以做确定性测试）。
   */
  constructor({ worldWidth, groundY, playerX, config = OBSTACLE, rng = Math.random }) {
    this.worldWidth = worldWidth;
    this.groundY = groundY;
    this.playerX = playerX;
    this.config = config;
    this.rng = rng;

    /** @type {Obstacle[]} 活动中的障碍。 */
    this.obstacles = [];
    /** 累计存活时间（秒），驱动难度递增。 */
    this.elapsed = 0;
    /** 距离下次生成的倒计时（秒）。 */
    this._timer = this.currentInterval();
    /** 本次生命周期内被越过的障碍总数（计分用，reset 清零）。 */
    this.dodgedCount = 0;
  }

  /** 当前障碍移动速度（随存活时间递增，带上限）。 */
  currentSpeed() {
    const c = this.config;
    return Math.min(c.maxSpeed, c.baseSpeed + c.speedGrowthPerSec * this.elapsed);
  }

  /** 当前生成间隔（随存活时间递减，带下限）。 */
  currentInterval() {
    const c = this.config;
    return Math.max(c.minInterval, c.baseInterval - c.intervalDecayPerSec * this.elapsed);
  }

  /** 生成一个障碍并加入活动列表。 */
  spawn() {
    const c = this.config;
    const width = c.minWidth + this.rng() * (c.maxWidth - c.minWidth);
    const height = c.minHeight + this.rng() * (c.maxHeight - c.minHeight);
    // 约一半概率贴地、一半为需要下压/低姿躲避的悬空障碍。
    const flying = this.rng() < 0.5;
    const y = flying
      ? Math.max(0, this.groundY - height - (60 + this.rng() * 80))
      : this.groundY - height;

    const ob = new Obstacle({ x: this.worldWidth, y, width, height });
    this.obstacles.push(ob);
    return ob;
  }

  /**
   * 推进一帧：累加难度时间、移动/回收障碍、按倒计时生成、统计越过数。
   * @param {number} dt 帧时长（秒）。
   * @returns {number} 本帧新增的「越过」障碍数（供计分即时奖励）。
   */
  update(dt) {
    this.elapsed += dt;
    const speed = this.currentSpeed();

    // 移动全部障碍。
    for (const ob of this.obstacles) {
      ob.update(dt, speed);
    }

    // 统计本帧新越过的障碍（右边界越过角色左边界即算躲过）。
    let dodgedThisFrame = 0;
    for (const ob of this.obstacles) {
      if (!ob.passed && ob.right < this.playerX) {
        ob.passed = true;
        dodgedThisFrame += 1;
        this.dodgedCount += 1;
      }
    }

    // 回收移出左边界的障碍（原地过滤，保持数组引用稳定）。
    let write = 0;
    for (let read = 0; read < this.obstacles.length; read++) {
      const ob = this.obstacles[read];
      if (ob.right >= 0) {
        this.obstacles[write++] = ob;
      }
    }
    this.obstacles.length = write;

    // 生成倒计时。
    this._timer -= dt;
    if (this._timer <= 0) {
      this.spawn();
      // 用「当前间隔」重置倒计时，使密度随难度递增而增加。
      this._timer += this.currentInterval();
      if (this._timer <= 0) this._timer = this.currentInterval();
    }

    return dodgedThisFrame;
  }

  /** 返回全部障碍的 AABB 列表（供碰撞检测/渲染）。 */
  getBoxes() {
    return this.obstacles.map((o) => o.getBox());
  }

  /** 清空所有障碍与难度进度，用于开局/重开，确保无跨局残留。 */
  reset() {
    this.obstacles.length = 0;
    this.elapsed = 0;
    this.dodgedCount = 0;
    this._timer = this.currentInterval();
  }
}

export default ObstacleSpawner;
