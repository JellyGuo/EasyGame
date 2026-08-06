// GameLoop：基于 requestAnimationFrame 的游戏主循环。
//
// 特性：
//  - 支持「固定步长」（fixedStep，累加器模式，物理/逻辑稳定）与「可变步长」两种模式；
//  - 每帧调用 update(dt) 与 render(alpha)：dt 单位为秒；
//    固定步长模式下 render 收到 [0,1) 的插值系数 alpha，可用于平滑渲染；
//  - start / stop / pause / resume 控制；
//  - 对超长帧（切后台、断点）做 dt 钳制，避免累加器爆炸（俗称 spiral of death）；
//  - raf / cancelRaf / now 均可注入，便于在无浏览器环境下做确定性单元测试。
//
// 不含任何具体玩法：update 与 render 由玩法层提供。

/**
 * @typedef {Object} GameLoopOptions
 * @property {(dt:number)=>void} [update]  逻辑更新回调，dt 为秒。
 * @property {(alpha:number)=>void} [render] 渲染回调，alpha 为插值系数（可变步长恒为 1）。
 * @property {number} [fixedStep]  固定步长（秒）。>0 时启用固定步长模式，如 1/60。
 * @property {number} [maxFrameTime=0.25] 单帧最大时间（秒），超出则钳制。
 * @property {number} [maxUpdatesPerFrame=5] 固定步长模式下单帧最多追赶的 update 次数。
 * @property {() => number} [now] 返回毫秒时间戳的函数（默认 performance.now / Date.now）。
 * @property {(cb:FrameRequestCallback)=>number} [raf] requestAnimationFrame 注入。
 * @property {(id:number)=>void} [cancelRaf] cancelAnimationFrame 注入。
 */

function defaultNow() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

export class GameLoop {
  /** @param {GameLoopOptions} [options] */
  constructor(options = {}) {
    this.update = options.update ?? (() => {});
    this.render = options.render ?? (() => {});
    this.fixedStep = typeof options.fixedStep === 'number' && options.fixedStep > 0
      ? options.fixedStep
      : 0;
    this.maxFrameTime = options.maxFrameTime ?? 0.25;
    this.maxUpdatesPerFrame = options.maxUpdatesPerFrame ?? 5;

    this._now = options.now ?? defaultNow;
    this._raf = options.raf
      ?? (typeof globalThis.requestAnimationFrame === 'function'
        ? globalThis.requestAnimationFrame.bind(globalThis)
        : ((cb) => globalThis.setTimeout(() => cb(this._now()), 16)));
    this._cancelRaf = options.cancelRaf
      ?? (typeof globalThis.cancelAnimationFrame === 'function'
        ? globalThis.cancelAnimationFrame.bind(globalThis)
        : globalThis.clearTimeout.bind(globalThis));

    /** 是否处于运行状态（start 与 stop 之间）。 */
    this.running = false;
    /** 是否暂停（运行中但不推进逻辑/渲染）。 */
    this.paused = false;

    this._rafId = null;
    this._lastTime = 0;
    this._accumulator = 0;

    /** 实时估算帧率（EMA 平滑）。 */
    this.fps = 0;
    /** 已累计的模拟时间（秒），仅统计非暂停帧。 */
    this.elapsed = 0;

    this._frame = this._frame.bind(this);
  }

  /** 允许运行时替换回调。 */
  setCallbacks({ update, render } = {}) {
    if (typeof update === 'function') this.update = update;
    if (typeof render === 'function') this.render = render;
  }

  /** 启动循环。重复调用无副作用。 */
  start() {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this._lastTime = this._now();
    this._accumulator = 0;
    this._rafId = this._raf(this._frame);
  }

  /** 停止循环并重置累加器/计时。 */
  stop() {
    if (!this.running) return;
    this.running = false;
    this.paused = false;
    if (this._rafId != null) {
      this._cancelRaf(this._rafId);
      this._rafId = null;
    }
    this._accumulator = 0;
  }

  /** 暂停：循环仍在调度，但不推进 update/render。 */
  pause() {
    if (!this.running) return;
    this.paused = true;
  }

  /** 从暂停恢复；重置 lastTime 以免产生一次巨大的 dt。 */
  resume() {
    if (!this.running) return;
    if (!this.paused) return;
    this.paused = false;
    this._lastTime = this._now();
  }

  /** 在暂停/运行之间切换，返回切换后的 paused 状态。 */
  togglePause() {
    if (!this.running) return this.paused;
    if (this.paused) this.resume();
    else this.pause();
    return this.paused;
  }

  /**
   * 单帧驱动。为便于测试，接受可选的时间戳 timestamp（毫秒）；
   * 未传入时使用注入的 now()。
   * @param {number} [timestamp]
   */
  _frame(timestamp) {
    if (!this.running) return;

    // 继续调度下一帧（即便本帧暂停，也保持循环存活以便及时 resume）。
    this._rafId = this._raf(this._frame);

    const current = typeof timestamp === 'number' ? timestamp : this._now();
    let frameTime = (current - this._lastTime) / 1000; // 转为秒
    this._lastTime = current;

    if (this.paused) {
      return;
    }

    if (frameTime < 0) frameTime = 0;
    // 钳制超长帧，避免累加器失控。
    if (frameTime > this.maxFrameTime) frameTime = this.maxFrameTime;

    // 帧率估算（指数滑动平均）。
    if (frameTime > 0) {
      const instFps = 1 / frameTime;
      this.fps = this.fps === 0 ? instFps : this.fps * 0.9 + instFps * 0.1;
    }

    if (this.fixedStep > 0) {
      this._accumulator += frameTime;
      let steps = 0;
      while (this._accumulator >= this.fixedStep && steps < this.maxUpdatesPerFrame) {
        this.update(this.fixedStep);
        this.elapsed += this.fixedStep;
        this._accumulator -= this.fixedStep;
        steps += 1;
      }
      // 若仍严重落后，丢弃积压，防止 spiral of death。
      if (this._accumulator >= this.fixedStep) {
        this._accumulator = this._accumulator % this.fixedStep;
      }
      const alpha = this._accumulator / this.fixedStep;
      this.render(alpha);
    } else {
      // 可变步长：直接以本帧时长推进。
      this.update(frameTime);
      this.elapsed += frameTime;
      this.render(1);
    }
  }
}

export default GameLoop;
