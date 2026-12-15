// The microphone as 16-bit mono PCM at 24 kHz, in pieces of a tenth of a second, for live transcription.
const rate = 24_000, pieceSize = 2400;
const processor = `class Pcm extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / ${rate}; this.step = 0; this.sum = 0; this.count = 0; this.frame = new Int16Array(240); this.filled = 0; }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      this.sum += channel[i]; this.count++; this.step++;
      if (this.step >= this.ratio) {
        this.step -= this.ratio;
        this.frame[this.filled++] = Math.round(Math.max(-1, Math.min(1, this.sum / this.count)) * 32767); this.sum = 0; this.count = 0;
        if (this.filled === 240) { this.port.postMessage(this.frame.slice()); this.filled = 0; }
      }
    }
    return true;
  }
}
registerProcessor('pcm-stream', Pcm);`;
const registered = new WeakMap<AudioContext, Promise<void>>();

// stop() hands over what is left of the last piece.
export async function tapPcm(context: AudioContext, source: AudioNode, onPiece: (pcm: Int16Array<ArrayBuffer>) => void): Promise<{ stop(): void }> {
  if (context.sampleRate < rate) throw new Error('Microphone rate too low for live transcription.');
  let ready = registered.get(context);
  if (!ready) {
    const url = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }));
    ready = context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    registered.set(context, ready);
  }
  await ready;
  const node = new AudioWorkletNode(context, 'pcm-stream'), mute = context.createGain();
  // Silent route to the output: the browser only runs a processor that is part of what it renders.
  mute.gain.value = 0; source.connect(node); node.connect(mute).connect(context.destination);
  void context.resume().catch(() => {});
  let piece = new Int16Array(pieceSize), filled = 0, stopped = false;
  node.port.onmessage = (event: MessageEvent<Int16Array>) => {
    if (stopped) return;
    piece.set(event.data, filled); filled += event.data.length;
    if (filled === pieceSize) { onPiece(piece); piece = new Int16Array(pieceSize); filled = 0; }
  };
  return { stop() {
    if (stopped) return;
    stopped = true; node.port.onmessage = null;
    try { source.disconnect(node); } catch { /* already gone */ }
    node.disconnect(); mute.disconnect();
    if (filled) onPiece(piece.slice(0, filled));
  } };
}
