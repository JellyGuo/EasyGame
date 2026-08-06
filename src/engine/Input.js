// Input：输入管理器。
//
// 把键盘（方向键 / 空格 / WASD）与鼠标（位置 / 按键 / 点击）统一为
// 可随时查询的输入状态，供玩法层轮询使用（而非直接监听事件）。
//
// 用法：
//   const input = new Input({ target: window, canvas });
//   input.attach();
//   // 每帧逻辑里：
//   if (input.left) player.x -= speed * dt;
//   if (input.justPressed('Space')) player.jump();
//   // 帧末调用，清理「本帧」边沿状态（justPressed/justReleased/clicked）：
//   input.update();
//
// 边沿语义：justPressed/justReleased/clicks 表示「自上次 update() 以来」发生的
// 一次性事件，需在每帧末尾调用 update() 复位，避免被多帧重复消费。

// 方向键的规范化：把箭头键与 WASD 都映射到 up/down/left/right 语义。
const DIRECTION_ALIASES = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
};

export class Input {
  /**
   * @param {Object} [options]
   * @param {EventTarget} [options.target] 键盘监听目标（默认 window/globalThis）。
   * @param {HTMLCanvasElement} [options.canvas] 鼠标坐标参照元素（用于换算画布内坐标）。
   * @param {boolean} [options.preventDefaultKeys=true] 是否阻止方向键/空格的默认滚动行为。
   */
  constructor(options = {}) {
    this.target = options.target ?? globalThis;
    this.canvas = options.canvas ?? null;
    this.preventDefaultKeys = options.preventDefaultKeys !== false;

    // 当前按住的键（event.code 集合）。
    this._down = new Set();
    // 本帧内刚按下 / 刚松开的键。
    this._justPressed = new Set();
    this._justReleased = new Set();

    // 鼠标状态。
    this.mouse = {
      x: 0,
      y: 0,
      down: false,
      /** 本帧发生的点击列表（帧末由 update 清空）。 */
      clicks: [],
      /** 本帧是否发生过点击（便捷布尔）。 */
      clicked: false,
    };

    this._attached = false;

    // 绑定处理器，保证 add/removeEventListener 引用一致。
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onMouseMove = this._onMouseMove.bind(this);
    this._onMouseDown = this._onMouseDown.bind(this);
    this._onMouseUp = this._onMouseUp.bind(this);
    this._onClick = this._onClick.bind(this);
    this._onBlur = this._onBlur.bind(this);
  }

  /** 绑定 DOM 事件监听。重复调用无副作用。 */
  attach() {
    if (this._attached) return;
    const t = this.target;
    t.addEventListener('keydown', this._onKeyDown);
    t.addEventListener('keyup', this._onKeyUp);
    // 失焦时清空按键，避免「按住时切窗口」导致的粘键。
    if (typeof t.addEventListener === 'function') {
      t.addEventListener('blur', this._onBlur);
    }

    const mouseTarget = this.canvas ?? this.target;
    mouseTarget.addEventListener('mousemove', this._onMouseMove);
    mouseTarget.addEventListener('mousedown', this._onMouseDown);
    mouseTarget.addEventListener('mouseup', this._onMouseUp);
    mouseTarget.addEventListener('click', this._onClick);

    this._attached = true;
  }

  /** 解绑所有监听并清空状态。 */
  detach() {
    if (!this._attached) return;
    const t = this.target;
    t.removeEventListener('keydown', this._onKeyDown);
    t.removeEventListener('keyup', this._onKeyUp);
    if (typeof t.removeEventListener === 'function') {
      t.removeEventListener('blur', this._onBlur);
    }

    const mouseTarget = this.canvas ?? this.target;
    mouseTarget.removeEventListener('mousemove', this._onMouseMove);
    mouseTarget.removeEventListener('mousedown', this._onMouseDown);
    mouseTarget.removeEventListener('mouseup', this._onMouseUp);
    mouseTarget.removeEventListener('click', this._onClick);

    this._attached = false;
    this.reset();
  }

  // ---- 键盘查询 API ----

  /** 指定 code 当前是否按住。 @param {string} code */
  isDown(code) {
    return this._down.has(code);
  }

  /** 指定 code 是否在「本帧」刚按下。 @param {string} code */
  justPressed(code) {
    return this._justPressed.has(code);
  }

  /** 指定 code 是否在「本帧」刚松开。 @param {string} code */
  justReleased(code) {
    return this._justReleased.has(code);
  }

  // 方向便捷布尔（箭头键或 WASD 任一按住即为真）。
  get left() {
    return this._down.has('ArrowLeft') || this._down.has('KeyA');
  }
  get right() {
    return this._down.has('ArrowRight') || this._down.has('KeyD');
  }
  get up() {
    return this._down.has('ArrowUp') || this._down.has('KeyW');
  }
  get down() {
    return this._down.has('ArrowDown') || this._down.has('KeyS');
  }
  /** 空格是否按住。 */
  get space() {
    return this._down.has('Space');
  }

  /**
   * 返回当前输入状态的快照（普通对象），便于日志/调试或跨模块传递。
   * @returns {{left:boolean,right:boolean,up:boolean,down:boolean,space:boolean,keys:string[],mouse:{x:number,y:number,down:boolean,clicked:boolean}}}
   */
  getState() {
    return {
      left: this.left,
      right: this.right,
      up: this.up,
      down: this.down,
      space: this.space,
      keys: [...this._down],
      mouse: {
        x: this.mouse.x,
        y: this.mouse.y,
        down: this.mouse.down,
        clicked: this.mouse.clicked,
      },
    };
  }

  /**
   * 帧末调用：清空「本帧」边沿状态（justPressed/justReleased/clicks）。
   * 持续按住状态（isDown / 方向布尔）不受影响。
   */
  update() {
    this._justPressed.clear();
    this._justReleased.clear();
    this.mouse.clicks.length = 0;
    this.mouse.clicked = false;
  }

  /** 完全复位所有状态。 */
  reset() {
    this._down.clear();
    this._justPressed.clear();
    this._justReleased.clear();
    this.mouse.x = 0;
    this.mouse.y = 0;
    this.mouse.down = false;
    this.mouse.clicks.length = 0;
    this.mouse.clicked = false;
  }

  // ---- 内部事件处理 ----

  _isGameKey(code) {
    return code === 'Space' || code in DIRECTION_ALIASES;
  }

  _onKeyDown(e) {
    const code = e.code;
    if (this.preventDefaultKeys && this._isGameKey(code) && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    // 忽略操作系统的自动重复（keydown 连发），只在首次按下记边沿。
    if (e.repeat) return;
    if (!this._down.has(code)) {
      this._justPressed.add(code);
    }
    this._down.add(code);
  }

  _onKeyUp(e) {
    const code = e.code;
    if (this.preventDefaultKeys && this._isGameKey(code) && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    this._down.delete(code);
    this._justReleased.add(code);
  }

  _updateMousePos(e) {
    // 换算为画布内 CSS 像素坐标（若提供 canvas 且支持 getBoundingClientRect）。
    if (this.canvas && typeof this.canvas.getBoundingClientRect === 'function') {
      const rect = this.canvas.getBoundingClientRect();
      // 兼容画布 CSS 尺寸与内部逻辑尺寸不一致的情况，按比例换算。
      const scaleX = rect.width ? (this.canvas.clientWidth || rect.width) / rect.width : 1;
      const scaleY = rect.height ? (this.canvas.clientHeight || rect.height) / rect.height : 1;
      this.mouse.x = (e.clientX - rect.left) * scaleX;
      this.mouse.y = (e.clientY - rect.top) * scaleY;
    } else {
      this.mouse.x = e.clientX ?? this.mouse.x;
      this.mouse.y = e.clientY ?? this.mouse.y;
    }
  }

  _onMouseMove(e) {
    this._updateMousePos(e);
  }

  _onMouseDown(e) {
    this._updateMousePos(e);
    this.mouse.down = true;
  }

  _onMouseUp(e) {
    this._updateMousePos(e);
    this.mouse.down = false;
  }

  _onClick(e) {
    this._updateMousePos(e);
    this.mouse.clicked = true;
    this.mouse.clicks.push({ x: this.mouse.x, y: this.mouse.y });
  }

  _onBlur() {
    // 失焦：释放全部按键，防止粘键。
    this._down.clear();
    this.mouse.down = false;
  }
}

export default Input;
