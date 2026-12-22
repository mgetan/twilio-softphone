/**
 * Web Audio API Microphone Volume Meter
 */
export class MicAudioMeter {
  constructor(onVolumeChange) {
    this.onVolumeChange = onVolumeChange;
    this.audioContext = null;
    this.analyser = null;
    this.microphone = null;
    this.stream = null;
    this.animationFrame = null;
    this.isRunning = false;
  }

  async start(deviceId = null) {
    this.stop();
    try {
      const constraints = {
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
        video: false,
      };
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.audioContext = new AudioContextClass();
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.5;

      this.microphone = this.audioContext.createMediaStreamSource(this.stream);
      this.microphone.connect(this.analyser);

      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.isRunning = true;

      const loop = () => {
        if (!this.isRunning) return;
        this.analyser.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const average = sum / dataArray.length;
        const volumeNormalized = Math.min(100, Math.round((average / 128) * 100));

        if (this.onVolumeChange) {
          this.onVolumeChange(volumeNormalized);
        }

        this.animationFrame = requestAnimationFrame(loop);
      };

      loop();
      return true;
    } catch (err) {
      console.warn('Microphone access for meter denied or unavailable:', err);
      return false;
    }
  }

  stop() {
    this.isRunning = false;
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    if (this.microphone) {
      try { this.microphone.disconnect(); } catch (_) {}
      this.microphone = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      try { this.audioContext.close(); } catch (_) {}
      this.audioContext = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.onVolumeChange) {
      this.onVolumeChange(0);
    }
  }
}
