# 任务清单

- [ ] #1 玩法层：关卡系统（1-3 关，通关/切关/胜利）（5 SP，优先级 high）
  - 说明：在玩法层新增关卡能力，不重建既有无限跑酷逻辑，而是叠加关卡编排：\n1) 在 src/game/config.js 新增 LEVELS 关卡表（1-3 关，每关含难度参数覆盖如 baseSpeed/speedGrowthPerSec/baseInterval/minInterval，以及通关目标 targetScore 或 targetTime）。\n2) 新增 src/game/LevelSystem.js：持有当前关卡索引、提供 current()/isCleared(score,time)/advance()/reset()，通关判定基于既有 ScoreSystem 分数或存活时间。\n3) 扩展 src/game/Game.js 状态机：PLAYING 中达成当前关目标 → 发出 'levelclear' 事件并切换到下一关（用关卡参数重置/覆盖 ObstacleSpawner 难度、保留累计分数）；通关末关 → 发出 'win' 事件并结束；碰撞仍触发 'gameover'。start/restart 从第 1 关（或选定关）开始，reset 无跨局残留。\n4) 在 src/game/index.js 导出 LevelSystem 与新增常量。\n5) 更新 test/game.test.mjs 覆盖新逻辑。\n保持玩法层零 DOM/音频/UI 依赖，仅通过 onEvent 发语义事件。
  - 依赖：无
  - 验收标准：LEVELS 关卡表定义 1-3 关且每关有独立难度参数与通关目标；LevelSystem 能判定当前关是否通关并推进到下一关；Game 在达成当前关目标时发出 levelclear 事件并按下一关参数继续，末关通关发出 win 事件并进入结束态，碰撞仍发出 gameover；restart/reset 后从起始关重开且分数与关卡进度归零、无跨局残留；test/game.test.mjs 新增用例全部通过。

- [ ] #2 新增本地排行榜模块（Top-N 持久化）（3 SP，优先级 normal）
  - 说明：新增独立能力域 src/leaderboard/，与 game/engine 解耦：\n1) src/leaderboard/Leaderboard.js：基于 localStorage（key 如 'easygame.leaderboard'）维护 Top-10 记录，每条含 { name, score, ts }。提供 getTop(n)、qualifies(score)、submit(name, score)、clear()。submit 按分数降序插入并裁剪到上限，返回名次（1-based，未入榜返回 null）。存储读写需容错（无 localStorage / 解析失败时降级为内存数组，不抛出）。\n2) src/leaderboard/index.js 出口：createLeaderboard(options)。\n3) 新增 test/leaderboard.test.mjs：mock/注入 storage，覆盖入榜排序、并列、裁剪到 N、qualifies 边界、clear、持久化读回、storage 缺失降级。\n不引用引擎/DOM 渲染，仅数据层。
  - 依赖：无
  - 验收标准：Leaderboard 提供 getTop/qualifies/submit/clear 接口；submit 按分数降序插入、裁剪到 Top-10 并返回正确名次（未入榜返回 null）；记录持久化到 localStorage 且可跨实例读回；localStorage 不可用或数据损坏时降级为内存数组且不抛异常；test/leaderboard.test.mjs 覆盖排序/裁剪/qualifies/clear/持久化/降级并全部通过。

- [ ] #3 UI 扩展：关卡进度 HUD + 通关/胜利提示 + 排行榜与名次界面（3 SP，优先级 high）
  - 说明：扩展 src/ui/GameUI.js 与 ui.css（不含玩法/数据逻辑，仅展示与回调）：\n1) HUD 增加当前关卡显示（如「第 2/3 关」）与关卡目标进度提示。\n2) 新增关卡通关过场提示（levelclear：短暂显示「过关！」）与胜利界面（win：显示通关祝贺 + 本局总分）。\n3) 结束/胜利界面展示本局名次（若入榜）与排行榜 Top 列表（接收外部传入的榜单数据渲染），入榜时提供简短名字录入并通过 onSubmitScore(name) 回调上报。\n4) 新增/扩展方法：showLevel(index,total)、showLevelClear()、showWin(score)、renderLeaderboard(list)、promptNameEntry(rank) 及回调 onSubmitScore、（可选）onSelectLevel。按钮大、图标化、文字精简，符合低龄审美。\n5) 更新 src/ui/test/ui.test.mjs 覆盖新界面与回调。\nUI 通过参数/回调与外部交互，不 import game/leaderboard 内部实现（依赖其接口数据形状）。
  - 依赖：#1、#2
  - 验收标准：HUD 实时显示当前关卡序号/总数；levelclear 触发过关提示、win 触发胜利界面并显示总分；结束/胜利界面渲染传入的排行榜 Top 列表并在入榜时显示本局名次；名字录入通过 onSubmitScore 回调上报；所有新按钮点击触发对应回调；src/ui/test/ui.test.mjs 新增用例全部通过。

- [ ] #4 集成装配：在 main.js 接线关卡系统、排行榜与 UI（2 SP，优先级 high）
  - 说明：在 src/main.js（独占）把新模块接线为端到端可玩流程，保持其为唯一装配层：\n1) 实例化 Leaderboard（createLeaderboard）。\n2) 扩展 Game 的 onEvent 处理：'levelclear' → ui.showLevelClear() + 关卡音效（可复用 SFX.SCORE）；'win' → 停 BGM、ui.showWin(score)、若 leaderboard.qualifies(score) 则 ui.promptNameEntry(rank) 并在 onSubmitScore 时 leaderboard.submit 后 ui.renderLeaderboard；'gameover' → 同上做入榜判定与展示。\n3) 每帧同步 HUD 关卡进度（ui.showLevel(current,total)）。\n4) UI onStart/onRestart 接入关卡起始；（可选）onSelectLevel 选择起始关。\n5) 静音/BGM 逻辑保持不变。\n确保 npm run build 通过、dev 端到端可玩。
  - 依赖：#1、#2、#3
  - 验收标准：npm run dev 后完整流程可玩：开始→逐关游玩、HUD 显示关卡进度→过关提示→通关末关显示胜利与总分→达标成绩录入名字并写入排行榜→结束/胜利界面查看排行榜→再来一局分数与关卡清零；碰撞结束同样触发入榜判定；静音开关仍即时生效；npm run build 产物在浏览器中同样可玩。
