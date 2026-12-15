// Live transcription (on unless STT_STREAMING=0): the user's speech goes to OpenAI while they talk, so the text is nearly ready when
// they stop. One connection per conversation, opened when the clone wakes. If anything
// fails here, finish() rejects and the turn is transcribed as a whole from the same audio, with the previous model.
export type LiveTranscriber = {
  // Opens the connection ahead of time, so the first sentence does not wait for it.
  warm(): void;
  begin(): void;
  // 16-bit mono PCM at 24 kHz.
  append(pcm: Buffer): void;
  finish(): Promise<{ text: string; seconds: number }>;
  close(): void;
};
export const liveTranscriptionModel = 'gpt-live-transcribe';
const bytesPerSecond = 48_000, answerTimeout = 2500;
export const maxPcmBytes = 62 * bytesPerSecond;
export function pcmToWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVEfmt ', 8, 'ascii'); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(24_000, 24); header.writeUInt32LE(bytesPerSecond, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36, 'ascii'); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
const url = 'wss://api.openai.com/v1/realtime?intent=transcription';

export function createLiveTranscriber(key: string, onPartial: (text: string) => void,
  connect: () => WebSocket = () => new WebSocket(url, { headers: { Authorization: `Bearer ${key}` } } as unknown as string[])): LiveTranscriber {
  let socket: WebSocket | undefined, queue: string[] = [], active = false, bytes = 0, text = '';
  let pending: { resolve(value: { text: string; seconds: number }): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout>; item?: string } | undefined;
  // Any failure drops the connection: the next turn starts clean on a new one.
  function drop(reason: string) {
    const old = socket; socket = undefined; queue = []; active = false;
    if (pending) { clearTimeout(pending.timer); pending.reject(new Error(`Transcrição ao vivo: ${reason}`)); pending = undefined; }
    try { old?.close(); } catch { /* already closed */ }
  }
  function send(message: object) {
    const data = JSON.stringify(message);
    if (socket?.readyState === 1) socket.send(data); else queue.push(data);
  }
  function warm() {
    if (socket && socket.readyState <= 1) return;
    let current: WebSocket;
    try { current = connect(); } catch { return; }
    socket = current; queue = [];
    send({ type: 'session.update', session: { type: 'transcription', audio: { input: { format: { type: 'audio/pcm', rate: 24000 }, turn_detection: null,
      transcription: { model: liveTranscriptionModel, languages: ['pt', 'en'], delay: 'medium', keywords: ['véi', 'velho', 'pô', 'tá ligado'],
        prompt: 'Conversa espontânea em português brasileiro ou em inglês (casual spoken English), com gírias, formas coloquiais e vícios de linguagem. Transcrever no idioma falado, sem traduzir. Preservar as palavras pronunciadas, sem formalizar ou expandir expressões coloquiais. Os termos sugeridos são apenas pistas: não os incluir se não forem falados.' } } } } });
    current.addEventListener('open', () => { if (socket !== current) return; for (const data of queue) current.send(data); queue = []; });
    current.addEventListener('error', () => { if (socket === current) drop('a conexão falhou.'); });
    current.addEventListener('close', () => { if (socket === current) drop('a conexão caiu.'); });
    current.addEventListener('message', (message) => {
      if (socket !== current) return;
      let event: { type?: string; delta?: string; transcript?: string; item_id?: string };
      try { event = JSON.parse(String(message.data)); } catch { return; }
      if (event.type === 'error' || event.type?.endsWith('input_audio_transcription.failed')) { drop('o serviço recusou o áudio.'); return; }
      if (event.type === 'input_audio_buffer.committed') { if (pending) pending.item = event.item_id; return; }
      if (event.type?.endsWith('input_audio_transcription.delta') && (active || pending) && typeof event.delta === 'string') { text += event.delta; onPartial(text.trim().slice(0, 4000)); return; }
      if (event.type?.endsWith('input_audio_transcription.completed') && pending && (!pending.item || pending.item === event.item_id)) {
        clearTimeout(pending.timer);
        pending.resolve({ text: String(event.transcript ?? '').replace(/\s+/g, ' ').trim().slice(0, 4000), seconds: bytes / bytesPerSecond });
        pending = undefined;
      }
    });
  }
  return {
    warm,
    begin() {
      // A turn still waiting for its text, or one that was dropped half-way, never mixes with the new one.
      if (pending) drop('outra fala começou.');
      const reused = socket?.readyState === 1;
      warm();
      if (reused) send({ type: 'input_audio_buffer.clear' });
      active = !!socket; bytes = 0; text = '';
    },
    append(pcm) {
      if (!active || pcm.length % 2 || !pcm.length) return;
      bytes += pcm.length;
      if (bytes > maxPcmBytes) { drop('a fala passou do limite.'); return; }
      send({ type: 'input_audio_buffer.append', audio: pcm.toString('base64') });
    },
    finish() {
      if (!active || bytes < bytesPerSecond / 10) { active = false; return Promise.reject(new Error('Transcrição ao vivo: sem áudio.')); }
      active = false;
      return new Promise((resolve, reject) => {
        pending = { resolve, reject, timer: setTimeout(() => drop('demorou demais.'), answerTimeout) };
        send({ type: 'input_audio_buffer.commit' });
      });
    },
    close() { drop('encerrada.'); },
  };
}
