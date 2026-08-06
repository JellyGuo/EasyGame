/**
 * UI 层入口：导出 GameUI 与样式。
 *
 * 用法：
 *   import { GameUI } from './ui/index.js';
 *   import './ui/ui.css'; // 由集成层/构建工具处理样式
 *
 *   const ui = new GameUI({
 *     root: document.getElementById('app'),
 *     onStart: () => startGame(),
 *     onRestart: () => restartGame(),
 *     onToggleMute: (muted) => audio.setMuted(muted),
 *   });
 */
export { GameUI, default } from './GameUI.js';
