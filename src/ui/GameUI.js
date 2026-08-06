/**
 * GameUI — 面向 8-12 岁儿童的游戏界面层（纯 DOM 覆盖层实现）。
 *
 * 职责边界：
 *  - 只负责三个界面（开始 / 游戏中 HUD / 结束）的呈现与显隐；
 *  - 通过回调把用户操作（开始 / 再来一局 / 静音切换）抛给外部；
 *  - 不包含任何玩法逻辑（不计分、不判碰撞、不驱动循环）。
 *
 * 设计要点（低龄友好）：
 *  - 按钮超大、圆润、图标化，文字精简；
 *  - 明快高饱和配色，见 ui.css。
 *
 * 对外接口：
 *  - show(name) / hide(name) / hideAll()      —— 显隐三个界面
 *  - showStart() / showHUD() / showEnd(score) —— 语义化快捷方法
 *  - setScore(score)                          —— HUD 实时分数
 *  - setFinalScore(score)                     —— 结束界面本局得分
 *  - setMuted(muted)                          —— 同步静音按钮图标/状态
 *  - on(event, handler)                       —— 追加回调（start/restart/toggleMute）
 *  - destroy()                                —— 从 DOM 移除，解绑事件
 *
 * 回调（构造参数或 on() 注册）：onStart / onRestart / onToggleMute
 */

const SCREENS = ['start', 'hud', 'end'];

export class GameUI {
  /**
   * @param {Object} [options]
   * @param {HTMLElement} [options.root=document.body] 挂载容器
   * @param {Function} [options.onStart] 点击开始按钮
   * @param {Function} [options.onRestart] 点击再来一局按钮
   * @param {Function} [options.onToggleMute] 点击静音按钮，参数为切换后的 muted 布尔值
   * @param {Document} [options.document=document] 便于测试时注入 DOM 环境
   */
  constructor(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    if (!doc) {
      throw new Error('GameUI 需要一个可用的 document 环境');
    }
    this._doc = doc;
    this._root = options.root || doc.body;

    // 回调表：允许构造时传入，也允许后续 on() 追加。
    this._handlers = {
      start: [],
      restart: [],
      toggleMute: [],
    };
    if (typeof options.onStart === 'function') this._handlers.start.push(options.onStart);
    if (typeof options.onRestart === 'function') this._handlers.restart.push(options.onRestart);
    if (typeof options.onToggleMute === 'function') this._handlers.toggleMute.push(options.onToggleMute);

    this._muted = false;
    this._score = 0;

    this._build();
  }

  /* ------------------------------------------------------------------ */
  /* 构建 DOM                                                            */
  /* ------------------------------------------------------------------ */
  _build() {
    const doc = this._doc;

    // 顶层容器：铺满父容器，居中放置各界面。
    const container = doc.createElement('div');
    container.className = 'game-ui';
    this._container = container;

    /* ---------- 开始界面 ---------- */
    const start = doc.createElement('div');
    start.className = 'ui-screen ui-start';
    start.setAttribute('data-screen', 'start');
    start.setAttribute('role', 'group');
    start.setAttribute('aria-label', '开始界面');

    const title = doc.createElement('div');
    title.className = 'ui-title';
    title.innerHTML = '<span class="ui-emoji" aria-hidden="true">🐰</span><span class="ui-title-text">快跑吧！</span>';

    // 玩法一句话图示提示：图标 + 极简文字。
    const howto = doc.createElement('div');
    howto.className = 'ui-howto';
    howto.setAttribute('aria-label', '玩法提示：按空格或上箭头跳过障碍');
    howto.innerHTML =
      '<span class="ui-howto-item"><span class="ui-emoji" aria-hidden="true">⬆️</span></span>' +
      '<span class="ui-howto-plus" aria-hidden="true">/</span>' +
      '<span class="ui-howto-item"><span class="ui-emoji" aria-hidden="true">␣</span></span>' +
      '<span class="ui-howto-arrow" aria-hidden="true">➡️</span>' +
      '<span class="ui-howto-item"><span class="ui-emoji" aria-hidden="true">🌵</span></span>' +
      '<span class="ui-howto-text">跳过它！</span>';

    const startBtn = doc.createElement('button');
    startBtn.type = 'button';
    startBtn.className = 'ui-btn ui-btn-primary ui-start-btn';
    startBtn.setAttribute('aria-label', '开始游戏');
    startBtn.innerHTML = '<span class="ui-emoji" aria-hidden="true">▶️</span><span class="ui-btn-text">开始</span>';
    this._startBtn = startBtn;

    start.appendChild(title);
    start.appendChild(howto);
    start.appendChild(startBtn);

    /* ---------- 游戏中 HUD ---------- */
    const hud = doc.createElement('div');
    hud.className = 'ui-screen ui-hud';
    hud.setAttribute('data-screen', 'hud');
    hud.setAttribute('role', 'group');
    hud.setAttribute('aria-label', '游戏中信息栏');

    const scoreBox = doc.createElement('div');
    scoreBox.className = 'ui-hud-score';
    scoreBox.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">⭐</span>' +
      '<span class="ui-hud-score-value" aria-live="polite">0</span>';
    this._hudScoreValue = scoreBox.querySelector('.ui-hud-score-value');

    const muteBtn = doc.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'ui-btn ui-btn-icon ui-mute-btn';
    muteBtn.setAttribute('aria-label', '静音开关');
    muteBtn.setAttribute('aria-pressed', 'false');
    muteBtn.innerHTML = '<span class="ui-emoji ui-mute-icon" aria-hidden="true">🔊</span>';
    this._muteBtn = muteBtn;
    this._muteIcon = muteBtn.querySelector('.ui-mute-icon');

    hud.appendChild(scoreBox);
    hud.appendChild(muteBtn);

    /* ---------- 结束界面 ---------- */
    const end = doc.createElement('div');
    end.className = 'ui-screen ui-end';
    end.setAttribute('data-screen', 'end');
    end.setAttribute('role', 'group');
    end.setAttribute('aria-label', '结束界面');

    const endTitle = doc.createElement('div');
    endTitle.className = 'ui-title';
    endTitle.innerHTML = '<span class="ui-emoji" aria-hidden="true">🎉</span><span class="ui-title-text">这局得分</span>';

    const finalScore = doc.createElement('div');
    finalScore.className = 'ui-end-score';
    finalScore.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">⭐</span>' +
      '<span class="ui-end-score-value">0</span>';
    this._endScoreValue = finalScore.querySelector('.ui-end-score-value');

    const restartBtn = doc.createElement('button');
    restartBtn.type = 'button';
    restartBtn.className = 'ui-btn ui-btn-primary ui-restart-btn';
    restartBtn.setAttribute('aria-label', '再来一局');
    restartBtn.innerHTML = '<span class="ui-emoji" aria-hidden="true">🔄</span><span class="ui-btn-text">再来一局</span>';
    this._restartBtn = restartBtn;

    end.appendChild(endTitle);
    end.appendChild(finalScore);
    end.appendChild(restartBtn);

    /* ---------- 组装 ---------- */
    this._screens = { start, hud, end };
    container.appendChild(start);
    container.appendChild(hud);
    container.appendChild(end);
    this._root.appendChild(container);

    // 默认只显示开始界面。
    this.hideAll();
    this.show('start');

    // 绑定事件（保留引用以便 destroy 解绑）。
    this._onStartClick = () => this._emit('start');
    this._onRestartClick = () => this._emit('restart');
    this._onMuteClick = () => {
      this.setMuted(!this._muted);
      this._emit('toggleMute', this._muted);
    };
    startBtn.addEventListener('click', this._onStartClick);
    restartBtn.addEventListener('click', this._onRestartClick);
    muteBtn.addEventListener('click', this._onMuteClick);
  }

  /* ------------------------------------------------------------------ */
  /* 显隐控制                                                            */
  /* ------------------------------------------------------------------ */
  /** 显示指定界面：'start' | 'hud' | 'end' */
  show(name) {
    const el = this._screens[name];
    if (!el) throw new Error(`未知界面: ${name}`);
    el.classList.add('is-visible');
    return this;
  }

  /** 隐藏指定界面 */
  hide(name) {
    const el = this._screens[name];
    if (!el) throw new Error(`未知界面: ${name}`);
    el.classList.remove('is-visible');
    return this;
  }

  /** 隐藏全部界面 */
  hideAll() {
    for (const name of SCREENS) this.hide(name);
    return this;
  }

  /** 语义化：仅显示开始界面 */
  showStart() {
    this.hideAll();
    return this.show('start');
  }

  /** 语义化：仅显示游戏中 HUD */
  showHUD() {
    this.hideAll();
    return this.show('hud');
  }

  /**
   * 语义化：仅显示结束界面，可同时设置本局得分。
   * @param {number} [score]
   */
  showEnd(score) {
    if (typeof score === 'number') this.setFinalScore(score);
    this.hideAll();
    return this.show('end');
  }

  /** 某界面是否可见 */
  isVisible(name) {
    const el = this._screens[name];
    return !!el && el.classList.contains('is-visible');
  }

  /* ------------------------------------------------------------------ */
  /* 数据更新                                                            */
  /* ------------------------------------------------------------------ */
  /** HUD 实时分数（游戏进行中每帧可调用） */
  setScore(score) {
    this._score = Number(score) || 0;
    if (this._hudScoreValue) this._hudScoreValue.textContent = String(this._score);
    return this;
  }

  /** 结束界面本局得分 */
  setFinalScore(score) {
    if (this._endScoreValue) this._endScoreValue.textContent = String(Number(score) || 0);
    return this;
  }

  /** 同步静音状态与按钮图标（不触发回调，供外部单向同步用） */
  setMuted(muted) {
    this._muted = !!muted;
    if (this._muteIcon) this._muteIcon.textContent = this._muted ? '🔇' : '🔊';
    if (this._muteBtn) {
      this._muteBtn.setAttribute('aria-pressed', this._muted ? 'true' : 'false');
      this._muteBtn.classList.toggle('is-muted', this._muted);
    }
    return this;
  }

  /** 当前静音状态 */
  isMuted() {
    return this._muted;
  }

  /* ------------------------------------------------------------------ */
  /* 事件                                                                */
  /* ------------------------------------------------------------------ */
  /**
   * 追加事件回调。
   * @param {'start'|'restart'|'toggleMute'} event
   * @param {Function} handler
   */
  on(event, handler) {
    if (!this._handlers[event]) throw new Error(`未知事件: ${event}`);
    if (typeof handler === 'function') this._handlers[event].push(handler);
    return this;
  }

  _emit(event, ...args) {
    const list = this._handlers[event] || [];
    for (const fn of list) {
      try {
        fn(...args);
      } catch (err) {
        // 单个回调异常不应影响 UI 或其他回调。
        // eslint-disable-next-line no-console
        if (typeof console !== 'undefined') console.error(`GameUI ${event} 回调异常:`, err);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 清理                                                                */
  /* ------------------------------------------------------------------ */
  /** 从 DOM 移除并解绑事件 */
  destroy() {
    if (this._startBtn) this._startBtn.removeEventListener('click', this._onStartClick);
    if (this._restartBtn) this._restartBtn.removeEventListener('click', this._onRestartClick);
    if (this._muteBtn) this._muteBtn.removeEventListener('click', this._onMuteClick);
    if (this._container && this._container.parentNode) {
      this._container.parentNode.removeChild(this._container);
    }
    this._screens = null;
    this._container = null;
  }
}

export default GameUI;
