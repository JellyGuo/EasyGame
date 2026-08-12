// 排行榜能力域统一出口。
//
// 集成层（main.js）与自测通过本文件引用排行榜能力：
//   import { createLeaderboard } from './leaderboard/index.js';
//
// 本能力域为纯数据层：不依赖 engine/game，也不做任何 DOM 渲染。

import { Leaderboard, DEFAULT_KEY, DEFAULT_LIMIT } from './Leaderboard.js';

/**
 * 工厂：创建一个排行榜实例。
 * @param {Object} [options] 见 Leaderboard 构造参数（storage/key/limit/now）。
 * @returns {Leaderboard}
 */
export function createLeaderboard(options = {}) {
  return new Leaderboard(options);
}

export { Leaderboard, DEFAULT_KEY, DEFAULT_LIMIT };
export default createLeaderboard;
