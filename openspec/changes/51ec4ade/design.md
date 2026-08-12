## 概述
本方案在既有 EasyGame 仓库（纯前端 Vite + ESM + Canvas2D 的横向跑酷躲避游戏，已完成引擎/玩法/音频/UI/集成七层）之上做**增量开发**，交付澄清确认的两项新范围：**1-3 个关卡**与**简单的计分 + 排行榜**。目标平台为 Web 浏览器、单机模式、1 周内可上线。不重建骨架，严格沿用既有分层与零硬依赖边界。

## 现状与差距
- 既有：单局无限跑酷（ObstacleSpawner 随时间递增难度）、实时计分（ScoreSystem，存活+躲避）、READY→PLAYING→GAMEOVER 状态机、开始/HUD/结束三态 UI、BGM/音效。
- 差距 1（关卡）：当前是「无限单局」，没有关卡概念。需新增 1-3 个可通关的关卡，每关有独立难度参数与通关目标，通关进入下一关，通关末关即胜利。
- 差距 2（排行榜）：当前**无任何持久化**，无排行榜。需新增本地排行榜（Top-N 分数榜）。

## 关键决策
- **关卡实现**：在玩法层新增 `LevelSystem` + config 关卡表（每关：难度参数覆盖 + 目标分数/存活目标）。Game 状态机扩展「关卡通关（LEVELCLEAR）/全部通关（WIN）」语义事件，复用现有 ScoreSystem 判定通关目标。关卡切换时按关卡表覆盖 ObstacleSpawner 难度参数。
- **排行榜实现**：新增独立 `src/leaderboard/` 模块，基于 `localStorage` 持久化 Top-10 分数（含名字与时间戳），提供 `getTop/submit/qualifies/clear` 纯接口。作为独立能力域，不侵入 game/engine。
- **UI**：扩展 GameUI，新增关卡选择/关卡进度 HUD、通关与胜利提示、结束界面展示本局名次与排行榜列表、成绩入榜时的名字录入。
- **集成**：仅在 `src/main.js` 接线新模块，保持其为唯一「知道所有模块」的装配层。

## 重要偏离说明（需审批知悉）
既有 design.md 明确将「排行榜、跨局持久化、localStorage」列为**非目标**。本次澄清用户明确要求「简单的排行榜」，属需求变更并**覆盖**原非目标。故本方案引入 localStorage 做本地排行榜持久化（不涉及后端/账号，仍为单机）。如不希望持久化，可退化为「仅当前会话内存排行榜」，请审批时指明。

## 拆分与边界（touched_files 互不相交）
1. 关卡系统 → `src/game/`（config.js / 新增 LevelSystem.js / Game.js / index.js）+ `test/game.test.mjs`
2. 排行榜模块 → 新增 `src/leaderboard/` + `test/leaderboard.test.mjs`
3. UI 扩展 → `src/ui/`（GameUI.js / ui.css / test）
4. 集成接线 → `src/main.js`（独占）
任务 1、2 无文件相交可并行；任务 3 依赖 1、2 的接口约定；任务 4 独占 main.js 并依赖 1/2/3。

## 影响范围
- 玩法层新增关卡编排，扩展 Game 事件；不破坏既有无限模式逻辑（末关可设为「无限」以兼容）。
- 引入 localStorage（新增浏览器存储副作用），需在测试中隔离/mock。
- 现有测试需同步更新（game.test / ui.test 覆盖新状态与新界面）。

## 非目标
- 不做后端、账号、云端全球榜。
- 不做移动端触控适配、多语言。
- 不新增原创美术/音效（沿用现有素材，允许简单复用/换色区分关卡）。

## 验证策略
- 单元测试：LevelSystem 通关/切关/胜利、Leaderboard 入榜排序/裁剪/持久化（mock localStorage）。
- 构建验证：`npm run build` 通过；`npm run dev` 端到端可玩（选关→通关→胜利→入榜→查看排行榜→重玩）。
