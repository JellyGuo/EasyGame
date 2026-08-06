// Obstacle：单个障碍物实体。
//
// 从世界右侧生成，随时间向左移动；离开左边界后由生成器回收。
// 纯逻辑对象，不引用引擎/DOM。

let _seq = 0;

export class Obstacle {
  /**
   * @param {Object} spec
   * @param {number} spec.x 左上角 x（生成时通常等于世界右边界）。
   * @param {number} spec.y 左上角 y。
   * @param {number} spec.width
   * @param {number} spec.height
   */
  constructor({ x, y, width, height }) {
    this.id = ++_seq;
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    /** 是否已被玩家越过（用于计分，仅计一次）。 */
    this.passed = false;
  }

  /**
   * 向左移动。
   * @param {number} dt 帧时长（秒）。
   * @param {number} speed 当前世界移动速度（像素/秒，正值表示向左）。
   */
  update(dt, speed) {
    this.x -= speed * dt;
  }

  /** 右边界（用于判定是否完全移出屏幕左侧）。 */
  get right() {
    return this.x + this.width;
  }

  /** 返回参与碰撞的 AABB。 */
  getBox() {
    return { x: this.x, y: this.y, width: this.width, height: this.height };
  }
}

export default Obstacle;
