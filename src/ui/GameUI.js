/**
 * GameUI — 面向 8-12 岁儿童的游戏界面层（纯 DOM 覆盖层实现）。
 *
 * 职责边界：
 *  - 负责各界面（开始 / 游戏中 HUD / 过关过场 / 结束 / 胜利）的呈现与显隐；
 *  - 通过回调把用户操作（开始 / 再来一局 / 静音切换 / 名字录入 / 选关）抛给外部；
 *  - 不包含任何玩法或数据逻辑（不计分、不判碰撞、不驱动循环、不读写排行榜）；
 *  - 排行榜/名次/关卡进度等均由外部通过参数传入，UI 只做渲染与回调。
 *
 * 设计要点（低龄友好）：
 *  - 按钮超大、圆润、图标化，文字精简；
 *  - 明快高饱和配色，见 ui.css。
 *
 * 对外接口：
 *  - show(name) / hide(name) / hideAll()      —— 显隐各界面
 *  - showStart() / showHUD() / showEnd(score) —— 语义化快捷方法
 *  - showLevelClear(message, duration)         —— 过关过场提示（可自动隐藏）
 *  - showWin(score)                            —— 全部通关胜利界面（含本局总分）
 *  - setScore(score)                          —— HUD 实时分数
 *  - setFinalScore(score)                     —— 结束界面本局得分
 *  - showLevel(index, total, progress)         —— HUD 当前关卡序号/总数与目标进度
 *  - renderLeaderboard(list)                   —— 渲染外部传入的排行榜 Top 列表
 *  - promptNameEntry(rank)                     —— 入榜时展示本局名次并请求录入名字
 *  - renderLevelSelect(total, current)         —— （可选）开始界面选关按钮
 *  - setMuted(muted)                          —— 同步静音按钮图标/状态
 *  - on(event, handler)                       —— 追加回调
 *  - destroy()                                —— 从 DOM 移除，解绑事件
 *
 * 回调（构造参数或 on() 注册）：
 *  onStart / onRestart / onToggleMute / onSubmitScore(name) / onSelectLevel(index)
 */

const SCREENS = ['start', 'hud', 'levelclear', 'end', 'win'];

export class GameUI {
  /**
   * @param {Object} [options]
   * @param {HTMLElement} [options.root=document.body] 挂载容器
   * @param {Function} [options.onStart] 点击开始按钮
   * @param {Function} [options.onRestart] 点击再来一局按钮
   * @param {Function} [options.onToggleMute] 点击静音按钮，参数为切换后的 muted 布尔值
   * @param {Function} [options.onSubmitScore] 入榜名字录入提交，参数为录入的名字字符串
   * @param {Function} [options.onSelectLevel] （可选）选择起始关卡，参数为 1-based 关卡序号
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
      selectLevel: [],
    };
    if (typeof options.onStart === 'function') this._handlers.start.push(options.onStart);
    if (typeof options.onRestart === 'function') this._handlers.restart.push(options.onRestart);
    if (typeof options.onToggleMute === 'function') this._handlers.toggleMute.push(options.onToggleMute);
    if (typeof options.onSubmitScore === 'function') this._handlers.submitScore.push(options.onSubmitScore);
    if (typeof options.onSelectLevel === 'function') this._handlers.selectLevel.push(options.onSelectLevel);

    this._muted = false;
    this._score = 0;
    this._levelIndex = 1;
    this._levelTotal = 1;
    this._currentRank = null;   // 本局名次（入榜时为 1-based，未入榜为 null）
    this._levelClearTimer = null;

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

    // 选关区（可选）：默认空，外部调用 renderLevelSelect(total) 后才出现。
    const levelSelect = doc.createElement('div');
    levelSelect.className = 'ui-level-select is-hidden';
    levelSelect.setAttribute('role', 'group');
    levelSelect.setAttribute('aria-label', '选择关卡');
    this._levelSelect = levelSelect;
    start.appendChild(levelSelect);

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

    // 关卡进度徽章：显示「第 X/Y 关」+ 目标进度条。
    const levelBox = doc.createElement('div');
    levelBox.className = 'ui-hud-level';
    levelBox.setAttribute('aria-label', '关卡进度');
    levelBox.innerHTML =
      '<span class="ui-hud-level-label" aria-live="polite">' +
      '<span class="ui-emoji" aria-hidden="true">🚩</span>' +
      '<span class="ui-hud-level-text">第 1/1 关</span>' +
      '</span>' +
      '<span class="ui-hud-progress" aria-hidden="true"><span class="ui-hud-progress-fill"></span></span>';
    this._hudLevelText = levelBox.querySelector('.ui-hud-level-text');
    this._hudProgress = levelBox.querySelector('.ui-hud-progress');
    this._hudProgressFill = levelBox.querySelector('.ui-hud-progress-fill');
    // 无进度数据时先隐藏进度条。
    this._hudProgress.classList.add('is-hidden');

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

    /**
     * 结果区构建器：本局名次 + 名字录入表单 + 排行榜 Top 列表。
     * end 与 win 界面各持有一份（DOM 不可共享），renderLeaderboard /
     * promptNameEntry 会同步更新两份，保证任一界面显示时数据一致。
     * @param {string} scope 'end' | 'win'，用于生成可定位的 class。
     */
    const buildResults = (scope) => {
      // 本局名次（入榜才显示）。
      const rank = doc.createElement('div');
      rank.className = `ui-rank ui-${scope}-rank is-hidden`;
      rank.setAttribute('aria-live', 'polite');
      rank.innerHTML =
        '<span class="ui-emoji" aria-hidden="true">🏅</span>' +
        '<span class="ui-rank-text"></span>';

      // 名字录入表单（入榜才显示）。
      const nameForm = doc.createElement('form');
      nameForm.className = `ui-nameentry ui-${scope}-nameentry is-hidden`;
      nameForm.setAttribute('aria-label', '录入你的名字');
      const nameInput = doc.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'ui-name-input';
      nameInput.setAttribute('maxlength', '8');
      nameInput.setAttribute('placeholder', '你的名字');
      nameInput.setAttribute('aria-label', '输入名字');
      const nameSubmit = doc.createElement('button');
      nameSubmit.type = 'submit';
      nameSubmit.className = 'ui-btn ui-btn-primary ui-name-submit';
      nameSubmit.setAttribute('aria-label', '保存名字');
      nameSubmit.innerHTML =
        '<span class="ui-emoji" aria-hidden="true">✅</span><span class="ui-btn-text">记下来</span>';
      nameForm.appendChild(nameInput);
      nameForm.appendChild(nameSubmit);

      // 排行榜 Top 列表。
      const board = doc.createElement('ol');
      board.className = `ui-leaderboard ui-${scope}-leaderboard`;
      board.setAttribute('aria-label', '排行榜');

      return { rank, nameForm, nameInput, nameSubmit, board };
    };

    /* ---------- 结束界面结果区 ---------- */
    const endResults = buildResults('end');
    end.appendChild(endTitle);
    end.appendChild(finalScore);
    end.appendChild(endResults.rank);
    end.appendChild(endResults.nameForm);
    end.appendChild(endResults.board);
    end.appendChild(restartBtn);

    /* ---------- 过关过场提示（levelclear，覆盖在 HUD 之上） ---------- */
    const levelclear = doc.createElement('div');
    levelclear.className = 'ui-screen ui-levelclear';
    levelclear.setAttribute('data-screen', 'levelclear');
    levelclear.setAttribute('role', 'status');
    levelclear.setAttribute('aria-label', '过关提示');
    const levelclearBanner = doc.createElement('div');
    levelclearBanner.className = 'ui-levelclear-banner';
    levelclearBanner.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">🎊</span>' +
      '<span class="ui-levelclear-text">过关！</span>';
    this._levelClearText = levelclearBanner.querySelector('.ui-levelclear-text');
    levelclear.appendChild(levelclearBanner);

    /* ---------- 胜利界面（win） ---------- */
    const win = doc.createElement('div');
    win.className = 'ui-screen ui-win';
    win.setAttribute('data-screen', 'win');
    win.setAttribute('role', 'group');
    win.setAttribute('aria-label', '胜利界面');

    const winTitle = doc.createElement('div');
    winTitle.className = 'ui-title ui-win-title';
    winTitle.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">🏆</span>' +
      '<span class="ui-title-text">全部通关！</span>';

    const winScore = doc.createElement('div');
    winScore.className = 'ui-win-score ui-end-score';
    winScore.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">⭐</span>' +
      '<span class="ui-win-score-value">0</span>';
    this._winScoreValue = winScore.querySelector('.ui-win-score-value');

    const winRestartBtn = doc.createElement('button');
    winRestartBtn.type = 'button';
    winRestartBtn.className = 'ui-btn ui-btn-primary ui-win-restart-btn';
    winRestartBtn.setAttribute('aria-label', '再来一局');
    winRestartBtn.innerHTML =
      '<span class="ui-emoji" aria-hidden="true">🔄</span><span class="ui-btn-text">再来一局</span>';
    this._winRestartBtn = winRestartBtn;

    const winResults = buildResults('win');
    win.appendChild(winTitle);
    win.appendChild(winScore);
    win.appendChild(winResults.rank);
    win.appendChild(winResults.nameForm);
    win.appendChild(winResults.board);
    win.appendChild(winRestartBtn);

    // 结果区引用集合：renderLeaderboard / promptNameEntry 同步更新 end 与 win。
    this._results = [endResults, winResults];

    /* ---------- 组装 ---------- */
    this._screens = { start, hud, levelclear, end, win };
    container.appendChild(start);
    container.appendChild(hud);
    container.appendChild(levelclear);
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

    // 名字录入表单提交（end / win 各一份）。
    this._onNameSubmit = (ev) => {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      const target = ev && ev.currentTarget;
      const input = target ? target.querySelector('.ui-name-input') : null;
      const raw = input ? String(input.value || '') : '';
      const name = raw.trim() || '小玩家';
      // 提交后隐藏两份录入表单，避免重复上报。
      this._hideNameEntry();
      this._emit('submitScore', name);
    };
    for (const r of this._results) {
      r.nameForm.addEventListener('submit', this._onNameSubmit);
    }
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

  /**
   * 过关过场提示（levelclear）：短暂显示「过关！」，覆盖在 HUD 之上，
   * 不隐藏其它界面（HUD 仍在背后）。
   * @param {string} [message='过关！'] 过场文案
   * @param {number} [duration] 自动隐藏毫秒数；>0 时到时自动隐藏，省略/<=0 则常驻由外部隐藏
   */
  showLevelClear(message = '过关！', duration) {
    if (this._levelClearText) this._levelClearText.textContent = String(message);
    // 清理上一次的自动隐藏计时器。
    if (this._levelClearTimer != null) {
      const view = this._doc.defaultView;
      if (view && typeof view.clearTimeout === 'function') view.clearTimeout(this._levelClearTimer);
      this._levelClearTimer = null;
    }
    this.show('levelclear');
    if (typeof duration === 'number' && duration > 0) {
      const view = this._doc.defaultView;
      if (view && typeof view.setTimeout === 'function') {
        this._levelClearTimer = view.setTimeout(() => {
          this._levelClearTimer = null;
          this.hideLevelClear();
        }, duration);
      }
    }
    return this;
  }

  /** 隐藏过关过场提示 */
  hideLevelClear() {
    return this.hide('levelclear');
  }

  /**
   * 语义化：显示胜利界面（全部通关），并设置本局总分。
   * @param {number} [score] 本局总分
   */
  showWin(score) {
    if (typeof score === 'number' && this._winScoreValue) {
      this._winScoreValue.textContent = String(Number(score) || 0);
    }
    this.hideAll();
    return this.show('win');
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

  /**
   * HUD 关卡进度：显示「第 index/total 关」，可选目标进度。
   * @param {number} index 当前关卡序号（1-based）
   * @param {number} total 总关卡数
   * @param {number} [progress] 目标进度 0..1（或 0..100，>1 视为百分比）；省略则隐藏进度条
   */
  showLevel(index, total, progress) {
    this._levelIndex = Number(index) || 1;
    this._levelTotal = Number(total) || 1;
    if (this._hudLevelText) {
      this._hudLevelText.textContent = `第 ${this._levelIndex}/${this._levelTotal} 关`;
    }
    if (this._hudProgress) {
      if (typeof progress === 'number' && isFinite(progress)) {
        let pct = progress > 1 ? progress : progress * 100;
        pct = Math.max(0, Math.min(100, pct));
        this._hudProgress.classList.remove('is-hidden');
        if (this._hudProgressFill) this._hudProgressFill.style.width = `${pct}%`;
        this._hudProgress.setAttribute('aria-valuenow', String(Math.round(pct)));
      } else {
        this._hudProgress.classList.add('is-hidden');
      }
    }
    return this;
  }

  /**
   * 渲染外部传入的排行榜 Top 列表（end 与 win 界面同步）。
   * @param {Array<{name:string, score:number}>} list 榜单数据（已按外部排序）
   */
  renderLeaderboard(list) {
    const items = Array.isArray(list) ? list : [];
    for (const r of this._results) {
      const board = r.board;
      // 清空。
      while (board.firstChild) board.removeChild(board.firstChild);
      if (items.length === 0) {
        board.classList.add('is-empty');
        continue;
      }
      board.classList.remove('is-empty');
      items.forEach((entry, i) => {
        const li = this._doc.createElement('li');
        li.className = 'ui-lb-item';
        const rankNo = i + 1;
        // 高亮本局名次对应行。
        if (this._currentRank != null && rankNo === this._currentRank) {
          li.classList.add('is-me');
        }
        const name = entry && entry.name != null ? String(entry.name) : '???';
        const score = entry && entry.score != null ? Number(entry.score) || 0 : 0;
        li.innerHTML =
          `<span class="ui-lb-rank">${rankNo}</span>` +
          `<span class="ui-lb-name"></span>` +
          `<span class="ui-lb-score">${score}</span>`;
        // 名字用 textContent 防注入。
        li.querySelector('.ui-lb-name').textContent = name;
        board.appendChild(li);
      });
    }
    return this;
  }

  /**
   * 入榜时：展示本局名次并请求录入名字（end 与 win 界面同步）。
   * 录入提交后通过 onSubmitScore(name) 回调上报。
   * @param {number} rank 本局名次（1-based）
   */
  promptNameEntry(rank) {
    this._currentRank = Number(rank) || null;
    for (const r of this._results) {
      const text = r.rank.querySelector('.ui-rank-text');
      if (text) text.textContent = this._currentRank ? `你排第 ${this._currentRank} 名！` : '';
      r.rank.classList.toggle('is-hidden', !this._currentRank);
      r.nameForm.classList.remove('is-hidden');
      if (r.nameInput) r.nameInput.value = '';
    }
    return this;
  }

  /** 隐藏名字录入表单（提交后调用），保留名次显示。 */
  _hideNameEntry() {
    for (const r of this._results) {
      r.nameForm.classList.add('is-hidden');
    }
    return this;
  }

  /**
   * 清空本局名次状态（重开时调用）：隐藏名次与录入表单。
   */
  clearRank() {
    this._currentRank = null;
    for (const r of this._results) {
      r.rank.classList.add('is-hidden');
      r.nameForm.classList.add('is-hidden');
      const text = r.rank.querySelector('.ui-rank-text');
      if (text) text.textContent = '';
    }
    return this;
  }

  /**
   * （可选）在开始界面渲染选关按钮，点击触发 onSelectLevel(index)。
   * @param {number} total 总关卡数
   * @param {number} [current] 当前选中关卡（1-based），用于高亮
   */
  renderLevelSelect(total, current) {
    if (!this._levelSelect) return this;
    const n = Math.max(0, Number(total) || 0);
    // 清空旧按钮及事件。
    while (this._levelSelect.firstChild) this._levelSelect.removeChild(this._levelSelect.firstChild);
    if (n <= 0) {
      this._levelSelect.classList.add('is-hidden');
      return this;
    }
    this._levelSelect.classList.remove('is-hidden');
    for (let i = 1; i <= n; i += 1) {
      const btn = this._doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-btn ui-btn-level';
      if (current != null && i === Number(current)) btn.classList.add('is-current');
      btn.setAttribute('aria-label', `选择第 ${i} 关`);
      btn.setAttribute('data-level', String(i));
      btn.textContent = String(i);
      btn.addEventListener('click', () => this._emit('selectLevel', i));
      this._levelSelect.appendChild(btn);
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
   * @param {'start'|'restart'|'toggleMute'|'submitScore'|'selectLevel'} event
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
    // 清理过关过场自动隐藏计时器。
    if (this._levelClearTimer != null) {
      const view = this._doc && this._doc.defaultView;
      if (view && typeof view.clearTimeout === 'function') view.clearTimeout(this._levelClearTimer);
      this._levelClearTimer = null;
    }
    if (this._startBtn) this._startBtn.removeEventListener('click', this._onStartClick);
    if (this._restartBtn) this._restartBtn.removeEventListener('click', this._onRestartClick);
    if (this._winRestartBtn) this._winRestartBtn.removeEventListener('click', this._onRestartClick);
    if (this._muteBtn) this._muteBtn.removeEventListener('click', this._onMuteClick);
    if (this._results) {
      for (const r of this._results) {
        if (r.nameForm) r.nameForm.removeEventListener('submit', this._onNameSubmit);
      }
    }
    if (this._container && this._container.parentNode) {
      this._container.parentNode.removeChild(this._container);
    }
    this._screens = null;
    this._container = null;
    this._results = null;
  }
}

export default GameUI;
