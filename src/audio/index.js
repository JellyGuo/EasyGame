/**
 * Public interface of the audio subsystem.
 *
 * The integration layer (src/main.js) should import from here only:
 *
 *   import { createAudio, SFX } from './audio/index.js';
 *
 *   const audio = createAudio();      // create the manager
 *   audio.unlock();                   // arm autoplay unlock on first gesture
 *   await audio.load();               // decode BGM + SFX
 *   audio.playBGM();                  // loop BGM (starts after first gesture)
 *   audio.play(SFX.JUMP);             // one-shot effects
 *   audio.toggleMute();               // instant global mute
 *
 * Nothing else in the codebase should reach into AudioManager internals.
 */
import { AudioManager } from './AudioManager.js';
import { SFX } from './sounds.js';

export { AudioManager, SFX };

/**
 * Factory that returns a ready-to-use AudioManager.
 * @param {ConstructorParameters<typeof AudioManager>[0]} [options]
 * @returns {AudioManager}
 */
export function createAudio(options) {
  return new AudioManager(options);
}

export default createAudio;
