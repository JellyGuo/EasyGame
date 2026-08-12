// 玩法层统一出口：集成层（#7）与自测通过本文件引用玩法能力：
//   import { Game, GameState, readIntent } from './game/index.js';
//
// 玩法层仅依赖引擎接口（Renderer/GameLoop/Input），不直接操作 DOM/音频/UI。

export { Game, GameState, readIntent, default as GameDefault } from './Game.js';
export { Player } from './Player.js';
export { Obstacle } from './Obstacle.js';
export { ObstacleSpawner } from './ObstacleSpawner.js';
export { ScoreSystem } from './ScoreSystem.js';
export { LevelSystem } from './LevelSystem.js';
export { intersects, firstHit } from './aabb.js';
export { LEVELS } from './config.js';
export * as GameConfig from './config.js';
