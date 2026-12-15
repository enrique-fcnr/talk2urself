// A line said before the answer ends on its own, and speech synthesis tends to stop it dead: the last syllable is cut
// with no decay and the answer follows straight on, which sounds like a glitch. Its audio is passed on as it arrives
// except for the last moment, which is held back; once the line is complete that tail fades out and a short breath of
// silence follows it. The last part of an answer ends the same way, without the breath, and a part in the middle of
// one is passed on unchanged (end with fade false), so sentences are never chopped. Audio is 16-bit little-endian mono PCM.
export function softEnding(onChunk: (pcm: Buffer) => void, { rate = 24000, holdMs = 200, fadeMs = 160, breathMs = 140 } = {}) {
  const hold = Math.round(rate * holdMs / 1000) * 2, fade = Math.round(rate * fadeMs / 1000) * 2;
  let held = Buffer.alloc(0), sent = 0;
  return {
    // Milliseconds of audio passed on so far.
    get sentMs() { return sent / 2 / rate * 1000; },
    push(pcm: Buffer) {
      held = Buffer.concat([held, pcm]);
      // Only whole samples go out, and never the last moment.
      const out = (held.length - hold) & ~1;
      if (out <= 0) return;
      sent += out;
      onChunk(held.subarray(0, out));
      held = held.subarray(out);
    },
    end({ fade: fading = true, breath = true } = {}) {
      const tail = Buffer.from(held.subarray(0, held.length & ~1)), samples = tail.length / 2, faded = fading ? Math.min(samples, fade / 2) : 0;
      // A cosine fade: gentle at first, then down to nothing.
      for (let i = 0; i < faded; i++) {
        const at = samples - faded + i, gain = 0.5 * (1 + Math.cos(Math.PI * (i + 1) / faded));
        tail.writeInt16LE(Math.round(tail.readInt16LE(at * 2) * gain), at * 2);
      }
      held = Buffer.alloc(0);
      const out = breath ? Buffer.concat([tail, Buffer.alloc(Math.round(rate * breathMs / 1000) * 2)]) : tail;
      sent += out.length;
      if (out.length) onChunk(out);
    },
  };
}
