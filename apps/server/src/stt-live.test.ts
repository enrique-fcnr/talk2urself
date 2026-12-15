import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createLiveTranscriber, type LiveTranscriber } from './stt-live.ts';
import { createApp } from './app.ts';
import type { VoiceProvider } from './voice.ts';

class FakeSocket extends EventTarget {
  readyState = 0; sent: Record<string, unknown>[] = [];
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.dispatchEvent(new Event('open')); }
  say(event: object) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) })); }
  types() { return this.sent.map((message) => message.type); }
}
const second = Buffer.alloc(48_000);
const transcription = 'conversation.item.input_audio_transcription.';

test('live transcription: speech sent before the connection opens is kept, in order, and the final text answers the turn', async () => {
  const sockets: FakeSocket[] = [], partial: string[] = [];
  const live = createLiveTranscriber('key', (text) => partial.push(text), () => { const socket = new FakeSocket(); sockets.push(socket); return socket as unknown as WebSocket; });
  live.begin(); live.append(second);
  sockets[0].open(); live.append(second);
  assert.deepEqual(sockets[0].types(), ['session.update', 'input_audio_buffer.append', 'input_audio_buffer.append']);
  sockets[0].say({ type: transcription + 'delta', item_id: 'a', delta: 'Oi, ' });
  const text = live.finish();
  sockets[0].say({ type: 'input_audio_buffer.committed', item_id: 'a' });
  sockets[0].say({ type: transcription + 'delta', item_id: 'a', delta: 'tudo bem?' });
  sockets[0].say({ type: transcription + 'completed', item_id: 'outro', transcript: 'de outra fala' });
  sockets[0].say({ type: transcription + 'completed', item_id: 'a', transcript: 'Oi,  tudo bem?' });
  assert.deepEqual(await text, { text: 'Oi, tudo bem?', seconds: 2 });
  assert.deepEqual(partial, ['Oi,', 'Oi, tudo bem?']);
  // The same connection serves the next turn, starting from an empty buffer.
  live.begin(); live.append(second);
  assert.equal(sockets.length, 1); assert.equal(sockets[0].types().at(-2), 'input_audio_buffer.clear');
  live.close();
});

test('live transcription: a lost connection or too little audio rejects, and the next turn opens a new connection', async () => {
  const sockets: FakeSocket[] = [];
  const live = createLiveTranscriber('key', () => {}, () => { const socket = new FakeSocket(); sockets.push(socket); return socket as unknown as WebSocket; });
  live.begin(); await assert.rejects(live.finish(), /sem áudio/);
  live.begin(); live.append(second); sockets[0].open();
  const text = live.finish(); sockets[0].dispatchEvent(new Event('close'));
  await assert.rejects(text, /caiu/);
  live.begin(); assert.equal(sockets.length, 2);
  live.append(second); sockets[1].dispatchEvent(new Event('close'));
  await assert.rejects(live.finish(), /sem áudio/, 'A connection lost mid-speech leaves the turn to its recording.');
  live.close();
});

for (const works of [true, false]) test(works ? 'a turn is answered from the live text without transcribing the recording' : 'when live transcription fails the turn is answered from the recording', async (t) => {
  let recordings = 0, heard = '', pieces = 0, recorded: Buffer | undefined, recordedAs = '';
  const voice = { model: 'teste', transcribe: async (audio: Buffer, mime: string) => { recordings++; recorded = audio; recordedAs = mime; return { text: 'Texto da gravação.', seconds: 1 }; },
    reply: async (messages: { content: string }[]) => { heard = messages.at(-1)!.content; return { text: 'Certo.', inputTokens: 1, outputTokens: 1, cachedTokens: 0 }; },
    speak: async () => Buffer.alloc(100) } as unknown as VoiceProvider;
  const live: LiveTranscriber = { warm() {}, begin() {}, append(pcm) { pieces += pcm.length; }, close() {},
    finish: async () => { if (!works) throw new Error('falhou'); return { text: 'Texto ao vivo.', seconds: 1 }; } };
  const app = await createApp({ voice, liveStt: () => live });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const socket = new WebSocket(address.replace('http:', 'ws:') + '/ws'), events: { type: string; state?: string; text?: string }[] = [];
  t.after(async () => { socket.close(); await app.close(); });
  socket.addEventListener('message', (message) => { if (typeof message.data === 'string') events.push(JSON.parse(message.data)); });
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
  const send = (message: object) => socket.send(JSON.stringify(message));
  send({ type: 'command', command: 'listen' }); send({ type: 'stt-start' }); socket.send(new Uint8Array(4800)); socket.send(new Uint8Array(4800));
  send({ type: 'audio-input', mime: 'audio/webm', seconds: 1 }); socket.send(new Uint8Array(500));
  for (let i = 0; i < 100 && !events.some((event) => event.state === 'speaking'); i++) await delay(20);
  assert.equal(pieces, 9600); assert.equal(recordings, works ? 0 : 1);
  // The fallback gets what was streamed (it has the start of an interruption), not the page's recording.
  if (!works) { assert.equal(recordedAs, 'audio/wav'); assert.equal(recorded!.length, 44 + 9600); assert.equal(recorded!.readUInt32LE(24), 24000); }
  assert.equal(heard, works ? 'Texto ao vivo.' : 'Texto da gravação.');
  assert.equal(events.some((event) => event.type === 'error'), false);
});
