/**
 * Audio resource manifest for EasyGame.
 *
 * Paths are resolved relative to the site root (served from `public/`).
 * All files under public/audio are CC0 (self-authored); see public/audio/LICENSE.txt.
 */

/** Background music track (looped). */
export const BGM = {
  key: 'bgm',
  src: 'audio/bgm.wav',
};

/** Sound-effect keys. Kept as named constants so callers avoid magic strings. */
export const SFX = Object.freeze({
  JUMP: 'jump',
  SCORE: 'score',
  HIT: 'hit',
});

/** Sound-effect manifest: key -> source path. */
export const SFX_SOURCES = Object.freeze({
  [SFX.JUMP]: 'audio/jump.wav',
  [SFX.SCORE]: 'audio/score.wav',
  [SFX.HIT]: 'audio/hit.wav',
});
