# UI 层（开始 / HUD / 结束）

面向 8-12 岁儿童的界面层，以 **DOM 覆盖层**实现，叠加在 `<canvas>` 之上。
只负责界面呈现与用户操作回调，**不含任何玩法逻辑**（不计分、不判碰撞、不驱动循环）。

## 三个界面

| 界面 | 内容 | 关键元素 |
| ---- | ---- | -------- |
| 开始 `start` | 大号开始按钮 + 玩法一句话图示提示 | `▶️ 开始` 按钮、`⬆️/␣ ➡️ 🌵 跳过它！` 提示 |
| 游戏中 HUD `hud` | 当前分数 + 静音按钮 | `⭐ 分数`、`🔊/🔇` 圆形静音按钮 |
| 结束 `end` | 本局得分 + 再来一局按钮 | `⭐ 得分`、`🔄 再来一局` 按钮 |

按钮超大、圆润、图标化、文字精简，明快高饱和配色（见 `ui.css`），适合低龄儿童操作。

## API

```js
import { GameUI } from './ui/index.js';
import './ui/ui.css';

const ui = new GameUI({
  root: document.getElementById('app'), // 默认 document.body
  onStart: () => {},                    // 点击「开始」
  onRestart: () => {},                  // 点击「再来一局」
  onToggleMute: (muted) => {},          // 点击静音，参数为切换后的 muted
});
```

显隐：
- `show(name)` / `hide(name)` / `hideAll()` —— `name` ∈ `'start' | 'hud' | 'end'`
- `showStart()` / `showHUD()` / `showEnd(score?)` —— 语义化快捷方法（互斥显示）
- `isVisible(name)` —— 查询可见性

数据：
- `setScore(score)` —— HUD 实时分数（进行中可每帧调用）
- `setFinalScore(score)` —— 结束界面本局得分
- `setMuted(muted)` / `isMuted()` —— 单向同步静音状态与按钮图标（不触发回调）

事件与清理：
- `on(event, handler)` —— 追加回调，`event` ∈ `'start' | 'restart' | 'toggleMute'`
- `destroy()` —— 从 DOM 移除并解绑事件

## 边界

- 不引用玩法 / 引擎 / 音频模块，通过回调与外部解耦；
- 静音按钮点击后先本地翻转图标，再以最新 `muted` 值回调，外部据此联动音频；
- 集成层（任务 #7）负责把回调接到玩法与音频，并每帧 `setScore`。

## 自测

见 `test/ui.test.mjs`（基于 jsdom）：验证三界面存在、按钮点击触发回调、
`setScore` 实时更新 HUD、静音切换回调与图标变化。
