
class SoundService {
  private ctx: AudioContext | null = null;
  public isEnabled: boolean = true;

  private init() {
    if (!this.isEnabled) return;
    
    // If context doesn't exist or was closed, create a new one
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    
    // Resume if suspended (browser security policy)
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(console.error);
    }
  }

  private playTone(freq: number, type: OscillatorType, duration: number, volume: number) {
    if (!this.isEnabled) return;
    this.init();
    
    // Re-verify context after init
    if (!this.ctx || this.ctx.state === 'closed') return;

    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
      
      gain.gain.setValueAtTime(volume, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    } catch (e) {
      console.warn("Sound playback failed", e);
    }
  }

  playMessageSent() {
    this.playTone(660, 'sine', 0.1, 0.1);
  }

  playMessageReceived() {
    this.playTone(440, 'sine', 0.15, 0.1);
    setTimeout(() => this.playTone(554, 'sine', 0.15, 0.08), 50);
  }

  playJoin() {
    this.playTone(523, 'sine', 0.2, 0.1);
    setTimeout(() => this.playTone(659, 'sine', 0.2, 0.1), 100);
  }

  playLeave() {
    this.playTone(659, 'sine', 0.2, 0.1);
    setTimeout(() => this.playTone(523, 'sine', 0.2, 0.1), 100);
  }

  playClick() {
    this.playTone(800, 'sine', 0.05, 0.05);
  }

  playAchievement() {
    this.playTone(523.25, 'triangle', 0.2, 0.1);
    setTimeout(() => this.playTone(659.25, 'triangle', 0.2, 0.1), 100);
    setTimeout(() => this.playTone(783.99, 'triangle', 0.3, 0.1), 200);
    setTimeout(() => this.playTone(1046.50, 'triangle', 0.5, 0.1), 300);
  }
}

export const sounds = new SoundService();
