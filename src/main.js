// 入口占位（脚手架阶段）——仅负责让画布按容器尺寸与设备像素比自适应，
// 渲染一块空白背景。真正的游戏接线由集成任务（#7）在此文件接管。

const canvas = document.getElementById('game-canvas');
const container = document.getElementById('game-container');

/** 根据容器尺寸与设备像素比调整画布分辨率，避免高分屏模糊。 */
function resizeCanvas() {
  if (!canvas || !container) return;
  const dpr = window.devicePixelRatio || 1;
  const { clientWidth, clientHeight } = container;
  canvas.width = Math.round(clientWidth * dpr);
  canvas.height = Math.round(clientHeight * dpr);

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 空白画布：填充明亮底色作为占位
    ctx.fillStyle = '#bfe9ff';
    ctx.fillRect(0, 0, clientWidth, clientHeight);
  }
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
