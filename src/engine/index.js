// 引擎层统一出口：对外暴露 Renderer、GameLoop、Input 三个模块。
// 玩法层 / UI 层 / 集成层通过本文件引用引擎能力：
//   import { Renderer, GameLoop, Input } from './engine/index.js';

export { Renderer } from './Renderer.js';
export { GameLoop } from './GameLoop.js';
export { Input } from './Input.js';

export { default as RendererDefault } from './Renderer.js';
export { default as GameLoopDefault } from './GameLoop.js';
export { default as InputDefault } from './Input.js';
