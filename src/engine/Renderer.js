// Renderer：Canvas 2D 渲染封装。
//
// 职责：
//  - 统一管理 <canvas> 的设备像素比（DPR）缩放，避免高分屏模糊；
//  - 提供以 CSS 像素为坐标系的基础绘制原语：clear / drawRect / drawSprite / drawText；
//  - 不含任何具体玩法，仅供玩法层与 UI 层调用。
//
// 坐标系约定：所有绘制 API 的坐标与尺寸均以「CSS 像素」为单位。
// resize() 会把画布 backing store 放大为 cssSize * dpr，并通过 setTransform
// 把绘制变换缩放回 CSS 像素，因此调用方无需关心 DPR。

/**
 * @typedef {Object} DrawSpriteOptions
 * @property {number} [rotation=0]  以弧度表示的旋转角，绕精灵中心旋转。
 * @property {number} [alpha=1]      透明度 0~1。
 * @property {boolean} [flipX=false] 水平翻转。
 * @property {boolean} [flipY=false] 垂直翻转。
 * @property {number} [sx]           源图裁剪起点 x（用于精灵表）。
 * @property {number} [sy]           源图裁剪起点 y。
 * @property {number} [sw]           源图裁剪宽。
 * @property {number} [sh]           源图裁剪高。
 */

export class Renderer {
  /**
   * @param {HTMLCanvasElement} canvas 目标画布元素。
   * @param {Object} [options]
   * @param {string} [options.background] 默认清屏底色（clear() 无参时使用）。
   * @param {boolean} [options.autoResize=false] 是否监听 window resize 自动重算尺寸。
   */
  constructor(canvas, options = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') {
      throw new TypeError('Renderer 需要一个有效的 HTMLCanvasElement');
    }
    /** @type {HTMLCanvasElement} */
    this.canvas = canvas;
    /** @type {CanvasRenderingContext2D} */
    this.ctx = canvas.getContext('2d');
    if (!this.ctx) {
      throw new Error('无法获取 canvas 2d 上下文');
    }

    this.background = options.background ?? '#000000';
    this._autoResize = options.autoResize === true;

    // 逻辑尺寸（CSS 像素）。由 resize() 维护。
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this._onResize = () => this.resize();
    if (this._autoResize && typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('resize', this._onResize);
    }

    this.resize();
  }

  /**
   * 根据画布的 CSS 显示尺寸与设备像素比重算 backing store 分辨率，
   * 并把上下文变换设为 dpr 缩放，使后续绘制以 CSS 像素为坐标。
   *
   * 若无法从布局读到 CSS 尺寸（如未挂载 DOM 的测试环境），
   * 退化为使用 canvas.width/height 属性作为逻辑尺寸。
   * @returns {{width:number,height:number,dpr:number}}
   */
  resize() {
    const dpr =
      (typeof globalThis.devicePixelRatio === 'number' && globalThis.devicePixelRatio) || 1;

    // 优先使用元素的 CSS 布局尺寸；不可用时回退到属性尺寸。
    let cssWidth = this.canvas.clientWidth;
    let cssHeight = this.canvas.clientHeight;
    if (!cssWidth || !cssHeight) {
      cssWidth = this.canvas.width || cssWidth || 0;
      cssHeight = this.canvas.height || cssHeight || 0;
    }

    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));

    this.width = cssWidth;
    this.height = cssHeight;
    this.dpr = dpr;

    // 以 CSS 像素为绘制坐标：缩放 = dpr。
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width: this.width, height: this.height, dpr };
  }

  /**
   * 清屏。传入颜色则填充该色，否则用构造时的 background。
   * 传入 null 表示清为透明（clearRect）。
   * @param {string|null} [color]
   */
  clear(color = this.background) {
    const { ctx } = this;
    if (color === null) {
      // 注意 clearRect 使用当前变换，坐标同为 CSS 像素。
      ctx.clearRect(0, 0, this.width, this.height);
      return;
    }
    ctx.save();
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();
  }

  /**
   * 绘制一个填充矩形（也用于无美术资源时的占位/自测）。
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @param {string} color
   */
  drawRect(x, y, w, h, color = '#ffffff') {
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  /**
   * 绘制精灵（图片）。支持整图或精灵表裁剪、旋转、翻转、透明度。
   * @param {CanvasImageSource} image 已加载的图片/画布等可绘制源。
   * @param {number} x 目标左上角 x（CSS 像素）。
   * @param {number} y 目标左上角 y。
   * @param {number} w 目标宽。
   * @param {number} h 目标高。
   * @param {DrawSpriteOptions} [opts]
   */
  drawSprite(image, x, y, w, h, opts = {}) {
    if (!image) return;
    const { ctx } = this;
    const {
      rotation = 0,
      alpha = 1,
      flipX = false,
      flipY = false,
      sx,
      sy,
      sw,
      sh,
    } = opts;

    ctx.save();
    if (alpha !== 1) ctx.globalAlpha = alpha;

    // 以精灵中心为锚点应用旋转/翻转，便于调用方直观使用。
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.translate(cx, cy);
    if (rotation) ctx.rotate(rotation);
    if (flipX || flipY) ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);

    const useSrcRect =
      sx !== undefined && sy !== undefined && sw !== undefined && sh !== undefined;
    if (useSrcRect) {
      ctx.drawImage(image, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    } else {
      ctx.drawImage(image, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }

  /**
   * 绘制文本。
   * @param {string} text
   * @param {number} x
   * @param {number} y
   * @param {Object} [opts]
   * @param {string} [opts.font='16px sans-serif']
   * @param {string} [opts.color='#ffffff']
   * @param {CanvasTextAlign} [opts.align='left']
   * @param {CanvasTextBaseline} [opts.baseline='top']
   * @param {number} [opts.alpha=1]
   * @param {string} [opts.strokeColor]  描边色（如需描边）。
   * @param {number} [opts.strokeWidth=0] 描边宽度。
   */
  drawText(text, x, y, opts = {}) {
    const { ctx } = this;
    const {
      font = '16px sans-serif',
      color = '#ffffff',
      align = 'left',
      baseline = 'top',
      alpha = 1,
      strokeColor,
      strokeWidth = 0,
    } = opts;

    ctx.save();
    if (alpha !== 1) ctx.globalAlpha = alpha;
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    if (strokeColor && strokeWidth > 0) {
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = strokeColor;
      ctx.strokeText(String(text), x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(String(text), x, y);
    ctx.restore();
  }

  /** 释放资源、解绑自动 resize 监听。 */
  destroy() {
    if (this._autoResize && typeof globalThis.removeEventListener === 'function') {
      globalThis.removeEventListener('resize', this._onResize);
    }
  }
}

export default Renderer;
