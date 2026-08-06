import { defineConfig } from 'vite';

// 纯前端静态站点配置：项目根即仓库根，构建产物输出到 dist/，
// 使用相对 base 以便部署到任意静态托管路径。
export default defineConfig({
  root: '.',
  base: './',
  publicDir: 'public',
  server: {
    open: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
  },
});
