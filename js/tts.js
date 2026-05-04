class GlobeTTS {
  constructor() {
    this.synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    this.voice = null;
    this.enabled = Boolean(this.synth);
    this._lastText = '';
    this._lastAt = 0;
    this._minRepeatGap = 300;
    this._ready = false;
    this._unlocked = false;

    if (!this.synth) {
      console.warn('Web Speech API is not available in this browser.');
      return;
    }

    this._loadVoices = () => {
      const voices = this.synth.getVoices();
      if (voices.length === 0) return;
      this.voice =
        voices.find(v => v.lang === 'en-US' && /samantha|karen|zira|susan/i.test(v.name)) ||
        voices.find(v => v.lang === 'en-US') ||
        voices.find(v => v.lang.startsWith('en'));
      this._ready = true;
    };

    this._loadVoices();
    if ('onvoiceschanged' in this.synth) {
      this.synth.addEventListener?.('voiceschanged', this._loadVoices);
      this.synth.onvoiceschanged = this._loadVoices;
    }

    this._installUnlockHandlers();
  }

  _installUnlockHandlers() {
    const unlock = () => this.unlock();
    document.addEventListener('pointerdown', unlock, { once: true, capture: true, passive: true });
    document.addEventListener('keydown', unlock, { once: true, capture: true });
  }

  unlock() {
    if (!this.synth || this._unlocked) return;
    this._unlocked = true;

    try {
      const utt = new SpeechSynthesisUtterance('ready');
      utt.lang = 'en-US';
      utt.volume = 0;
      utt.rate = 1;
      utt.pitch = 1;
      this.synth.resume();
      this.synth.speak(utt);
    } catch (err) {
      console.warn('TTS unlock failed:', err);
    }
  }

  speak(text) {
    const normalized = String(text || '').trim();
    if (!this.enabled || !this.synth || !normalized) return false;

    const now = typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
    if (normalized === this._lastText && now - this._lastAt < this._minRepeatGap) {
      return false;
    }

    this._lastText = normalized;
    this._lastAt = now;
    this._loadVoices();

    try {
      if (this.synth.paused) this.synth.resume();
      this.synth.cancel();

      const utt = new SpeechSynthesisUtterance(normalized);
      utt.lang = 'en-US';
      if (this.voice) utt.voice = this.voice;
      utt.rate = 0.92;
      utt.pitch = 1.0;
      this.synth.speak(utt);
      return true;
    } catch (err) {
      console.warn('TTS speak failed:', err);
      return false;
    }
  }

  toggle() {
    if (!this.synth) return false;

    this.enabled = !this.enabled;
    if (!this.enabled) {
      this.synth.cancel();
      this._lastText = '';
    } else {
      this.unlock();
    }
    return this.enabled;
  }

  reset() {
    this._lastText = '';
    this._lastAt = 0;
  }
}

export const tts = new GlobeTTS();
