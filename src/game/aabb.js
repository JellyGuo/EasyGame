// AABB（轴对齐包围盒）碰撞检测工具。
//
// 玩法层的角色与障碍物都用「左上角 (x,y) + 宽高 (width,height)」描述矩形，
// 本模块提供纯函数式的相交判定，无任何引擎/DOM 依赖，便于确定性单元测试。

/**
 * @typedef {Object} Box AABB 矩形（左上角坐标 + 宽高，单位为逻辑/CSS 像素）。
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * 判断两个 AABB 是否相交（重叠）。
 * 采用「分离轴」判据：只要在任一轴上分离即不相交。
 * 边界相接（仅一条边重合、无面积重叠）视为不相交，避免像素级误判。
 * @param {Box} a
 * @param {Box} b
 * @returns {boolean}
 */
export function intersects(a, b) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * 判断矩形 a 是否与任一候选矩形相交。
 * @param {Box} a
 * @param {Iterable<Box>} boxes
 * @returns {Box|null} 命中的第一个矩形，未命中返回 null。
 */
export function firstHit(a, boxes) {
  for (const b of boxes) {
    if (intersects(a, b)) return b;
  }
  return null;
}

export default intersects;
