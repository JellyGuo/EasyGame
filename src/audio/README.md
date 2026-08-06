# 音频子系统 (src/audio)

封装音频加载与播放，供集成层 (`src/main.js`) 接线调用。基于 **Web Audio API** 实现，
遵守浏览器自动播放策略：音频在首次用户交互前保持锁定，交互后自动解锁并启动 BGM。

## 对外接口

只从 `src/audio/index.js` 导入：

```js
import { createAudio, SFX } from './audio/index.js';

const audio = createAudio();   // 或 new AudioManager(options)
audio.unlock();                // 注册首次交互解锁（点击/按键/触摸）
await audio.load();            // 加载并解码 BGM + 音效
audio.playBGM();               // 循环播放 BGM（未解锁时排队，解锁后自动开始）
audio.play(SFX.JUMP);          // 播放音效：SFX.JUMP / SFX.SCORE / SFX.HIT
audio.stop(SFX.JUMP);          // 停止某类音效（尽力而为）
audio.toggleMute();            // 全局静音开关，即时生效
audio.setMuted(true);          // 显式设置静音
audio.stopBGM();               // 停止背景音乐
audio.stopAll();               // 停止全部音频
```

### API 摘要

| 方法 / 属性        | 说明                                             |
| ------------------ | ------------------------------------------------ |
| `createAudio(opts)`| 工厂函数，返回 `AudioManager` 实例               |
| `unlock()`         | 注册首次用户手势监听；触发后 `resume()` 并启动待播 BGM，幂等 |
| `load()`           | 拉取并解码全部音频（`decodeAudioData`），幂等，返回 Promise |
| `playBGM()`        | 请求循环播放 BGM；已解锁立即播，否则待解锁后自动播 |
| `stopBGM()`        | 停止 BGM                                          |
| `play(name)`       | 播放一次性音效（未解锁时按自动播放策略忽略）      |
| `stop(name)`       | 停止指定音效的所有实例                           |
| `setMuted(bool)` / `toggleMute()` | 全局静音（切换 master gain，立即生效） |
| `muted` / `isUnlocked` / `isLoaded` | 只读状态                        |
| `dispose()`        | 释放监听并关闭 AudioContext                       |

### 自动播放策略

`playBGM()` 可在任意时刻调用；若尚未发生用户交互，播放请求会被记录，
待 `unlock()` 捕获到首次 `pointerdown`/`mousedown`/`touchstart`/`keydown` 后，
`AudioContext.resume()` 完成再启动 BGM，因此不会被浏览器拦截。音效 `play()`
在解锁前同样被忽略，避免抛出策略错误。

### 静音

静音通过 master `GainNode` 的增益在 0/1 间切换实现，音频不停止，
因此静音/恢复都是即时生效的。

## 资源

音频文件位于 `public/audio/`（`bgm.wav` / `jump.wav` / `score.wav` / `hit.wav`），
均为项目自制、CC0 授权，见 `public/audio/LICENSE.txt`。可用
`python3 scripts/gen_audio.py` 重新生成。

## 自测

`node src/audio/audioManager.test.mjs` —— 使用 mock 的 Web Audio API 与事件目标，
验证加载、静音即时生效、首次交互解锁并启动 BGM、音效触发等行为。
