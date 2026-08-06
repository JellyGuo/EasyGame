/**
 * AudioManager — audio subsystem for EasyGame.
 *
 * Responsibilities:
 *  - Load and decode audio assets (BGM + SFX) via the Web Audio API.
 *  - Play looping background music and one-shot sound effects.
 *  - Provide a global mute switch that takes effect immediately.
 *  - Respect browser autoplay policy: audio stays locked until the first user
 *    gesture, after which the AudioContext is resumed and any requested BGM
 *    starts automatically (so it is never blocked by the browser).
 *
 * This module only exposes an interface for the integration layer; it does not
 * touch the DOM game canvas, gameplay logic, or UI. All external dependencies
 * (AudioContext, event target, fetch) are injectable to keep it testable.
 */
import { BGM, SFX, SFX_SOURCES } from './sounds.js';

const UNLOCK_EVENTS = ['pointerdown', 'mousedown', 'touchstart', 'keydown'];

export class AudioManager {
  /**
   * @param {object} [options]
   * @param {() => AudioContext} [options.audioContextFactory] context factory
   * @param {EventTarget} [options.target] gesture source (defaults to window)
   * @param {typeof fetch} [options.fetch] fetch implementation
   * @param {string} [options.basePath] prefix prepended to asset paths
   * @param {number} [options.bgmVolume] BGM gain (0..1)
   * @param {number} [options.sfxVolume] SFX gain (0..1)
   */
  constructor(options = {}) {
    const {
      audioContextFactory,
      target,
      fetch: fetchImpl,
      basePath = '',
      bgmVolume = 0.5,
      sfxVolume = 0.8,
    } = options;

    this._ctxFactory =
      audioContextFactory ||
      (() => {
        const Ctx =
          typeof AudioContext !== 'undefined'
            ? AudioContext
            : typeof webkitAudioContext !== 'undefined'
            ? webkitAudioContext // eslint-disable-line no-undef
            : null;
        if (!Ctx) throw new Error('Web Audio API is not supported in this environment');
        return new Ctx();
      });
    this._target =
      target || (typeof window !== 'undefined' ? window : null);
    this._fetch =
      fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
    this._basePath = basePath;
    this._bgmVolume = bgmVolume;
    this._sfxVolume = sfxVolume;

    this._ctx = null;
    this._master = null; // master gain (mute switch)
    this._bgmGain = null;
    this._sfxGain = null;

    this._buffers = new Map(); // key -> AudioBuffer
    this._bgmSource = null; // currently-playing BGM source node
    this._activeSfx = new Map(); // name -> Set<AudioBufferSourceNode>

    this._muted = false;
    this._loaded = false;
    this._unlocked = false;
    this._bgmRequested = false; // BGM asked to play; starts once unlocked
    this._unlockHandler = null;
  }

  get muted() {
    return this._muted;
  }

  get isUnlocked() {
    return this._unlocked;
  }

  get isLoaded() {
    return this._loaded;
  }

  /** Lazily create the AudioContext and gain graph. */
  _ensureContext() {
    if (this._ctx) return this._ctx;
    const ctx = this._ctxFactory();
    this._ctx = ctx;
    this._master = ctx.createGain();
    this._master.gain.value = this._muted ? 0 : 1;
    this._master.connect(ctx.destination);

    this._bgmGain = ctx.createGain();
    this._bgmGain.gain.value = this._bgmVolume;
    this._bgmGain.connect(this._master);

    this._sfxGain = ctx.createGain();
    this._sfxGain.gain.value = this._sfxVolume;
    this._sfxGain.connect(this._master);
    return ctx;
  }

  /**
   * Load and decode all audio assets. Safe to call once; subsequent calls are
   * no-ops. Returns when every asset is decoded.
   */
  async load() {
    if (this._loaded) return;
    if (!this._fetch) throw new Error('No fetch implementation available for loading audio');
    const ctx = this._ensureContext();

    const entries = [[BGM.key, BGM.src], ...Object.entries(SFX_SOURCES)];
    await Promise.all(
      entries.map(async ([key, src]) => {
        const res = await this._fetch(this._basePath + src);
        if (!res || (res.ok === false)) {
          throw new Error(`Failed to fetch audio asset: ${src}`);
        }
        const arrayBuffer = await res.arrayBuffer();
        const buffer = await this._decode(ctx, arrayBuffer);
        this._buffers.set(key, buffer);
      })
    );
    this._loaded = true;
  }

  _decode(ctx, arrayBuffer) {
    // decodeAudioData supports both promise and callback styles across browsers.
    return new Promise((resolve, reject) => {
      const ret = ctx.decodeAudioData(arrayBuffer, resolve, reject);
      if (ret && typeof ret.then === 'function') ret.then(resolve, reject);
    });
  }

  /**
   * Arm the autoplay unlock. Registers one-time listeners for the first user
   * gesture; on that gesture the AudioContext is resumed and any requested BGM
   * begins. Call this once during app init. Idempotent.
   */
  unlock() {
    if (this._unlocked || this._unlockHandler) return;
    this._ensureContext();
    if (!this._target || typeof this._target.addEventListener !== 'function') {
      // No event target (e.g. headless): unlock immediately.
      this._doUnlock();
      return;
    }
    this._unlockHandler = () => {
      this._doUnlock();
    };
    for (const evt of UNLOCK_EVENTS) {
      this._target.addEventListener(evt, this._unlockHandler, { once: false });
    }
  }

  _doUnlock() {
    if (this._unlocked) return;
    this._unlocked = true;
    this._removeUnlockListeners();
    const ctx = this._ensureContext();
    const resumed =
      ctx.state === 'suspended' && typeof ctx.resume === 'function'
        ? ctx.resume()
        : Promise.resolve();
    Promise.resolve(resumed)
      .catch(() => {})
      .then(() => {
        if (this._bgmRequested) this._startBgm();
      });
  }

  _removeUnlockListeners() {
    if (!this._unlockHandler || !this._target) return;
    for (const evt of UNLOCK_EVENTS) {
      this._target.removeEventListener(evt, this._unlockHandler);
    }
    this._unlockHandler = null;
  }

  /**
   * Request looping background music. If audio is already unlocked it starts
   * immediately; otherwise it is deferred until the first user gesture so the
   * browser autoplay policy is respected.
   */
  playBGM() {
    this._bgmRequested = true;
    this._ensureContext();
    if (this._unlocked) this._startBgm();
  }

  _startBgm() {
    const ctx = this._ensureContext();
    const buffer = this._buffers.get(BGM.key);
    if (!buffer) return; // not loaded yet
    if (this._bgmSource) return; // already playing
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this._bgmGain);
    source.onended = () => {
      if (this._bgmSource === source) this._bgmSource = null;
    };
    source.start(0);
    this._bgmSource = source;
  }

  /** Stop background music. */
  stopBGM() {
    this._bgmRequested = false;
    if (this._bgmSource) {
      try {
        this._bgmSource.stop();
      } catch (_) {
        /* already stopped */
      }
      this._bgmSource = null;
    }
  }

  /**
   * Play a one-shot sound effect by key (see SFX). No-op if not loaded or the
   * key is unknown. Fire-and-forget.
   * @param {string} name
   */
  play(name) {
    if (!this._unlocked) return; // respect autoplay policy for SFX too
    const ctx = this._ensureContext();
    const buffer = this._buffers.get(name);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this._sfxGain);
    let set = this._activeSfx.get(name);
    if (!set) {
      set = new Set();
      this._activeSfx.set(name, set);
    }
    set.add(source);
    source.onended = () => set.delete(source);
    source.start(0);
    return source;
  }

  /**
   * Stop all currently-playing instances of a sound effect (best effort).
   * @param {string} name
   */
  stop(name) {
    const set = this._activeSfx.get(name);
    if (!set) return;
    for (const source of set) {
      try {
        source.stop();
      } catch (_) {
        /* already stopped */
      }
    }
    set.clear();
  }

  /** Stop all audio (BGM + every active SFX). */
  stopAll() {
    this.stopBGM();
    for (const name of this._activeSfx.keys()) this.stop(name);
  }

  /**
   * Set the global mute state. Takes effect immediately by toggling the master
   * gain; audio keeps playing while muted so unmuting is instant too.
   * @param {boolean} value
   */
  setMuted(value) {
    this._muted = !!value;
    if (this._master) this._master.gain.value = this._muted ? 0 : 1;
    return this._muted;
  }

  /** Flip the global mute state. Returns the new muted value. */
  toggleMute() {
    return this.setMuted(!this._muted);
  }

  /** Release listeners and close the AudioContext. */
  async dispose() {
    this.stopAll();
    this._removeUnlockListeners();
    if (this._ctx && typeof this._ctx.close === 'function') {
      try {
        await this._ctx.close();
      } catch (_) {
        /* ignore */
      }
    }
    this._ctx = null;
    this._loaded = false;
  }
}

export default AudioManager;
