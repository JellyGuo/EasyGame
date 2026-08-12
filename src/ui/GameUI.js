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
 *  - show(name) / hide(name) / hideAll()      —— 显隐界面
 *  - showStart() / showHUD() / showEnd(score) —— 语义化快捷方法
 *  - showWin(score)                           —— 通关胜利界面（负/非有限分退化为 0）
 *  - setScore(score)                          —— HUD 实时分数
 *  - setLevel(current, total)                 —— HUD 关卡指示「关卡 1/3」（非法入参夹取/退化）
 *  - setFinalScore(score)                     —— 结束/胜利界面本局得分（负/非有限退化为 0）
 *  - showLeaderboard(entries)                 —— 渲染排行榜（名次/名字/分数；空榜占位；缺字段过滤）
 *  - setMuted(muted)                          —— 同步静音按钮图标/状态
 *  - on(event, handler)                       —— 追加回调（start/restart/toggleMute/submitScore）
 *  - destroy()                                —— 从 DOM 移除，解绑事件
 *
 * 回调（构造参数或 on() 注册）：onStart / onRestart / onToggleMute / onSubmitScore(name, score)
 *
 * 边界纪律：本层只做展示与回调，绝不 import 玩法/排行榜模块，数据一律经参数传入。
 */

const SCREENS = ['start', 'hud', 'end', 'win'];

/** 排行榜面板最多渲染的名次条数，避免越界渲染。 */
const LEADERBOARD_MAX = 10;

export class GameUI {
  /**
   * @param {Object} [options]
   * @param {HTMLElement} [options.root=document.body] 挂载容器
   * @param {Function} [options.onStart] 点击开始按钮
   * @param {Function} [options.onRestart] 点击再来一局按钮
   * @param {Function} [options.onToggleMute] 点击静音按钮，参数为切换后的 muted 布尔值
   * @param {Function} [options.onSubmitScore] 提交成绩，参数为 (name, score)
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
      submitScore: [],
    };
    if (typeof options.onStart === 'function') this._handlers.start.push(options.onStart);
    if (typeof options.onRestart === 'function') this._handlers.restart.push(options.onRestart);
    if (typeof options.onToggleMute === 'function') this._handlers.toggleMute.push(options.onToggleMute);
    if (typeof options.onSubmitScore === 'function') this._handlers.submitScore.push(options.onSubmitScore);

    this._muted = false;
    this._score = 0;
    this._finalScore = 0;
    // 收集所有界面上的名字输入框与榜单容器，供统一渲染/取值。
    this._nameInputs = [];
    this._submitBtns = [];
    this._leaderboardLists = [];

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

    // 关卡指示：如「关卡 1/3」。
    const levelBox = doc.createElement('div');
    levelBox.className = 'ui-hud-level';
    levelBox.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">🚩</span>' +
      '<span class="ui-hud-level-value" aria-live="polite">关卡 1/1</span>';
    this._hudLevelValue = levelBox.querySelector('.ui-hud-level-value');

    const muteBtn = doc.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'ui-btn ui-btn-icon ui-mute-btn';
    muteBtn.setAttribute('aria-label', '静音开关');
    muteBtn.setAttribute('aria-pressed', 'false');
    muteBtn.innerHTML = '<span class="ui-emoji ui-mute-icon" aria-hidden="true">🔊</span>';
    this._muteBtn = muteBtn;
    this._muteIcon = muteBtn.querySelector('.ui-mute-icon');

    hud.appendChild(scoreBox);
    hud.appendChild(levelBox);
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
    // 名字录入表单 + 排行榜面板（结束界面）。
    end.appendChild(this._buildNameEntry());
    end.appendChild(this._buildLeaderboard());
    end.appendChild(restartBtn);

    /* ---------- 通关胜利界面 ---------- */
    const win = doc.createElement('div');
    win.className = 'ui-screen ui-win';
    win.setAttribute('data-screen', 'win');
    win.setAttribute('role', 'group');
    win.setAttribute('aria-label', '通关胜利界面');

    const winTitle = doc.createElement('div');
    winTitle.className = 'ui-title';
    winTitle.innerHTML = '<span class="ui-emoji" aria-hidden="true">🏆</span><span class="ui-title-text">全部通关！</span>';

    const winScore = doc.createElement('div');
    winScore.className = 'ui-end-score ui-win-score';
    winScore.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">⭐</span>' +
      '<span class="ui-win-score-value">0</span>';
    this._winScoreValue = winScore.querySelector('.ui-win-score-value');

    const winRestartBtn = doc.createElement('button');
    winRestartBtn.type = 'button';
    winRestartBtn.className = 'ui-btn ui-btn-primary ui-restart-btn ui-win-restart-btn';
    winRestartBtn.setAttribute('aria-label', '再来一局');
    winRestartBtn.innerHTML = '<span class="ui-emoji" aria-hidden="true">🔄</span><span class="ui-btn-text">再来一局</span>';
    this._winRestartBtn = winRestartBtn;

    win.appendChild(winTitle);
    win.appendChild(winScore);
    win.appendChild(this._buildNameEntry());
    win.appendChild(this._buildLeaderboard());
    win.appendChild(winRestartBtn);

    /* ---------- 组装 ---------- */
    this._screens = { start, hud, end, win };
    container.appendChild(start);
    container.appendChild(hud);
    container.appendChild(end);
    container.appendChild(win);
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
    winRestartBtn.addEventListener('click', this._onRestartClick);
    muteBtn.addEventListener('click', this._onMuteClick);

    // 名字提交：读取对应输入框的值，连同本局得分上报。
    this._onSubmitClick = (evt) => {
      const btn = evt.currentTarget;
      const input = btn && btn._nameInput;
      const raw = input ? input.value : '';
      const name = typeof raw === 'string' ? raw.trim() : '';
      this._emit('submitScore', name, this._finalScore);
    };
    for (const btn of this._submitBtns) {
      btn.addEventListener('click', this._onSubmitClick);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 子组件构建：名字录入表单 / 排行榜面板                                */
  /* ------------------------------------------------------------------ */
  /**
   * 构建名字录入表单（输入框 + 提交按钮）。
   * 提交按钮通过 _nameInput 关联其输入框，供统一的点击处理读值。
   * @returns {HTMLElement}
   */
  _buildNameEntry() {
    const doc = this._doc;
    const form = doc.createElement('div');
    form.className = 'ui-name-entry';
    form.setAttribute('role', 'group');
    form.setAttribute('aria-label', '录入名字上榜');

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'ui-name-input';
    input.setAttribute('maxlength', '12');
    input.setAttribute('placeholder', '写下你的名字');
    input.setAttribute('aria-label', '名字');

    const submitBtn = doc.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'ui-btn ui-btn-primary ui-submit-btn';
    submitBtn.setAttribute('aria-label', '提交成绩');
    submitBtn.innerHTML = '<span class="ui-emoji" aria-hidden="true">✅</span><span class="ui-btn-text">上榜</span>';
    submitBtn._nameInput = input;

    form.appendChild(input);
    form.appendChild(submitBtn);

    this._nameInputs.push(input);
    this._submitBtns.push(submitBtn);
    return form;
  }

  /**
   * 构建排行榜面板（标题 + 列表容器）。
   * @returns {HTMLElement}
   */
  _buildLeaderboard() {
    const doc = this._doc;
    const panel = doc.createElement('div');
    panel.className = 'ui-leaderboard';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', '排行榜');

    const title = doc.createElement('div');
    title.className = 'ui-leaderboard-title';
    title.innerHTML = '<span class="ui-emoji" aria-hidden="true">🏅</span><span>排行榜</span>';

    const list = doc.createElement('ol');
    list.className = 'ui-leaderboard-list';

    panel.appendChild(title);
    panel.appendChild(list);
    this._leaderboardLists.push(list);
    return panel;
  }

  /* ------------------------------------------------------------------ */
  /* 显隐控制                                                            */
  /* ------------------------------------------------------------------ */
  /** 显示指定界面：'start' | 'hud' | 'end' | 'win' */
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
    const safe = Number.isFinite(Number(score)) ? Number(score) : 0;
    this._finalScore = safe < 0 ? 0 : safe;
    const text = String(this._finalScore);
    if (this._endScoreValue) this._endScoreValue.textContent = text;
    if (this._winScoreValue) this._winScoreValue.textContent = text;
    return this;
  }

  /**
   * 设置 HUD 关卡指示，如「关卡 1/3」。
   * 防御性边界：current/total 非法（非数、<1、current>total）时做夹取/安全退化，
   * 保证渲染的关卡序号始终落在 [1, total] 且 total>=1，不抛异常、不越界。
   * @param {number} current 当前关卡（1-based）
   * @param {number} total 总关卡数
   */
  setLevel(current, total) {
    let totalN = Number(total);
    totalN = Number.isFinite(totalN) ? Math.floor(totalN) : 1;
    if (totalN < 1) totalN = 1;

    let currentN = Number(current);
    currentN = Number.isFinite(currentN) ? Math.floor(currentN) : 1;
    if (currentN < 1) currentN = 1;
    if (currentN > totalN) currentN = totalN; // 夹取，避免越界（如 5/3 → 3/3）

    if (this._hudLevelValue) this._hudLevelValue.textContent = `关卡 ${currentN}/${totalN}`;
    return this;
  }

  /**
   * 显示通关胜利界面，并设置本局总分。
   * 防御性边界：score 为负 / 非有限数时显示为 0。
   * @param {number} [score]
   */
  showWin(score) {
    this.setFinalScore(score);
    this.hideAll();
    return this.show('win');
  }

  /**
   * 渲染排行榜面板（名次 / 名字 / 分数）。
   * 防御性边界：entries 非数组按空榜处理；逐项过滤缺字段/非法项
   * （name 非空字符串、score 有限数）；空榜显示占位提示；最多渲染
   * LEADERBOARD_MAX 条，不抛异常、不渲染越界内容。
   * @param {Array<{name:string, score:number}>} entries
   */
  showLeaderboard(entries) {
    const doc = this._doc;
    const list = Array.isArray(entries) ? entries : [];
    const valid = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const name = typeof item.name === 'string' ? item.name.trim() : '';
      const scoreN = Number(item.score);
      if (name === '' || !Number.isFinite(scoreN)) continue; // 过滤缺字段/非法项
      valid.push({ name, score: Math.floor(scoreN) });
      if (valid.length >= LEADERBOARD_MAX) break; // 防越界
    }

    for (const listEl of this._leaderboardLists) {
      // 清空旧内容。
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);

      if (valid.length === 0) {
        const empty = doc.createElement('li');
        empty.className = 'ui-leaderboard-empty';
        empty.textContent = '还没有记录，快来当第一名！';
        listEl.appendChild(empty);
        continue;
      }

      valid.forEach((entry, i) => {
        const li = doc.createElement('li');
        li.className = 'ui-leaderboard-row';

        const rank = doc.createElement('span');
        rank.className = 'ui-lb-rank';
        rank.textContent = String(i + 1); // 名次 1-based

        const nameEl = doc.createElement('span');
        nameEl.className = 'ui-lb-name';
        nameEl.textContent = entry.name; // 用 textContent 防注入

        const scoreEl = doc.createElement('span');
        scoreEl.className = 'ui-lb-score';
        scoreEl.textContent = String(entry.score);

        li.appendChild(rank);
        li.appendChild(nameEl);
        li.appendChild(scoreEl);
        listEl.appendChild(li);
      });
    }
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
   * @param {'start'|'restart'|'toggleMute'|'submitScore'} event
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
    if (this._winRestartBtn) this._winRestartBtn.removeEventListener('click', this._onRestartClick);
    if (this._muteBtn) this._muteBtn.removeEventListener('click', this._onMuteClick);
    if (this._submitBtns && this._onSubmitClick) {
      for (const btn of this._submitBtns) btn.removeEventListener('click', this._onSubmitClick);
    }
    if (this._container && this._container.parentNode) {
      this._container.parentNode.removeChild(this._container);
    }
    this._screens = null;
    this._container = null;
    this._nameInputs = [];
    this._submitBtns = [];
    this._leaderboardLists = [];
  }
}

export default GameUI;
