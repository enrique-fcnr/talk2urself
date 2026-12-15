import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from './app.ts';
import { createMemoryPreload } from './memory-preload.ts';
import type { MemoryContext, MemoryService } from './memory.ts';
import type { VoiceProvider } from './voice.ts';

const context = (version: number): MemoryContext => ({ summary: '', profile: [], relevant: [], recent: [], version, gaps: [], categories: [] }) as unknown as MemoryContext;
const signal = () => AbortSignal.timeout(5000);

test('memory read ahead: one reading per speech, reused by the turn', async () => {
  let loads = 0;
  const ahead = createMemoryPreload({ load: async () => context(++loads), settled: async () => {}, writes: () => 0 });
  ahead.start(); ahead.start(); await delay(5); ahead.start();
  assert.equal((await ahead.take(signal())).version, 1); assert.equal(loads, 1);
});

test('memory read ahead is dropped when it is old or when something was written since', async () => {
  let loads = 0, writes = 0, now = 0;
  const ahead = createMemoryPreload({ load: async () => context(++loads), settled: async () => {}, writes: () => writes, now: () => now });
  ahead.start(); await delay(5); now = 61_000;
  assert.equal((await ahead.take(signal())).version, 2, 'too old');
  ahead.start(); await delay(5); writes++;
  assert.equal((await ahead.take(signal())).version, 4, 'written after the reading');
});

test('memory written while the reading ahead is under way makes the turn read again', async () => {
  let loads = 0, writes = 0;
  const ahead = createMemoryPreload({ load: async () => { const version = ++loads; await delay(30); return context(version); }, settled: async () => {}, writes: () => writes });
  ahead.start(); await delay(5); const taken = ahead.take(signal()); writes++;
  assert.equal((await taken).version, 2);
});

test('memory read ahead that fails or is late is read again at the end of the speech', async () => {
  let loads = 0;
  const failing = createMemoryPreload({ load: async () => { if (++loads === 1) throw new Error('fora do ar'); return context(loads); }, settled: async () => {}, writes: () => 0 });
  failing.start(); assert.equal((await failing.take(signal())).version, 2);
  let calls = 0;
  const late = createMemoryPreload({ load: async (stop) => { const version = ++calls; await delay(version === 1 ? 5000 : 5, undefined, { signal: stop }); return context(version); }, settled: async () => {}, writes: () => 0, patienceMs: 20 });
  late.start(); assert.equal((await late.take(signal())).version, 2); late.drop();
});

test('ending the conversation stops waiting for memory', async () => {
  const ahead = createMemoryPreload({ load: (stop) => delay(5000, context(1), { signal: stop }), settled: async () => {}, writes: () => 0 });
  const turn = new AbortController(); ahead.start(); await delay(5);
  const taken = ahead.take(turn.signal), from = Date.now(); turn.abort();
  await assert.rejects(taken); assert.ok(Date.now() - from < 1000);
});

// A conversation through the real server, with a database that refuses saves made from an old version, as the real one does.
async function conversation(t: TestContext, options: { saveMs?: number; trimMs?: number } = {}) {
  const steps: string[] = []; let version = 0, last = ''; const turns: { id: string; assistant: string }[] = [], known: MemoryContext[] = [];
  const memory = { acquire: () => () => {}, inspect: async () => context(version), load: async () => { throw new Error('unused'); },
    loadBase: async () => { steps.push('load'); await delay(20); return { ...context(version), recent: turns.map((turn) => ({ role: 'assistant', content: turn.assistant })) } as MemoryContext; },
    save: async (id: string, _user: string, assistant: string, from: MemoryContext) => {
      await delay(options.saveMs ?? 0);
      if (from.version !== version) { steps.push('refused'); throw new Error('Contexto desatualizado'); }
      version++; last = id; turns.push({ id, assistant }); steps.push('saved'); },
    trimReply: async (id: string, kept: string) => { await delay(options.trimMs ?? 0); turns.find((turn) => turn.id === id)!.assistant = kept; steps.push('trimmed'); },
    forgetTurn: async (id: string) => { turns.splice(turns.findIndex((turn) => turn.id === id), 1); steps.push('forgot'); } } as unknown as MemoryService;
  const voice = { model: 'teste', transcribe: async () => { steps.push('heard'); return { text: 'Uma pergunta completa.', seconds: 1 }; },
    reply: async (_messages: unknown, _signal: unknown, given: MemoryContext) => { known.push(given); steps.push('reply');
      return { text: 'Primeira frase da resposta. Segunda frase, que vem depois da primeira.', learning: { summary: 's', updates: [], gaps: [] }, inputTokens: 1, outputTokens: 1, cachedTokens: 0 }; },
    speak: async () => Buffer.alloc(100) } as unknown as VoiceProvider;
  const app = await createApp({ voice, memory }), address = await app.listen({ host: '127.0.0.1', port: 0 });
  const open = async () => {
    const socket = new WebSocket(address.replace('http:', 'ws:') + '/ws'), states: string[] = [];
    socket.addEventListener('message', (message) => { if (typeof message.data === 'string') { const event = JSON.parse(message.data); if (event.type === 'state') states.push(event.state); if (event.type === 'error') steps.push(`error: ${event.message}`); } });
    await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
    const send = (message: object) => socket.send(JSON.stringify(message));
    const until = async (done: () => boolean, what: string) => { for (let i = 0; i < 200 && !done(); i++) await delay(10); assert.ok(done(), `${what}: ${steps.join(', ')}`); };
    send({ type: 'command', command: 'listen' });
    t.after(() => socket.close());
    return { send, until, states, talk: () => send({ type: 'user-speaking' }),
      finish: () => { send({ type: 'audio-input', mime: 'audio/webm', seconds: 1 }); socket.send(new Uint8Array(500)); },
      speaking: () => until(() => states.at(-1) === 'speaking', 'speaking') };
  };
  t.after(() => app.close());
  return { steps, known, open, turns, lastId: () => last };
}
const errors = (steps: string[]) => steps.filter((step) => step.startsWith('error') || step === 'refused');

test('memory is read when the user starts talking, and once per turn', async (t) => {
  const { steps, open } = await conversation(t), page = await open();
  page.talk(); await page.until(() => steps.includes('load'), 'load'); assert.deepEqual(steps, ['load']);
  page.finish(); await page.speaking();
  assert.equal(steps.filter((step) => step === 'load').length, 1); assert.deepEqual(errors(steps), []);
});

test('speaking right after an answer waits for it to be saved before reading memory', async (t) => {
  const { steps, open, known } = await conversation(t, { saveMs: 150 }), page = await open();
  page.talk(); page.finish(); await page.speaking();
  page.send({ type: 'command', command: 'playback-ended' }); page.talk(); page.finish();
  await page.until(() => known.length === 2, 'second reply'); await page.until(() => steps.filter((step) => step === 'saved').length === 2, 'saved');
  assert.equal(known[1].version, 1); assert.equal(known[1].recent.length, 1); assert.deepEqual(errors(steps), []);
});

test('after an interruption memory is read only once the reply was cut to what was heard', async (t) => {
  const { steps, open, known } = await conversation(t, { trimMs: 120 }), page = await open();
  page.talk(); page.finish(); await page.speaking(); await page.until(() => steps.includes('saved'), 'saved');
  page.send({ type: 'interrupt', heard: 45 }); page.talk(); await delay(40);
  assert.equal(steps.filter((step) => step === 'load').length, 1, 'still waiting for the cut');
  page.finish(); await page.until(() => known.length === 2, 'second reply');
  assert.match(known[1].recent[0].content, /…$/); assert.deepEqual(errors(steps), []);
});

test('picking up a sentence answered too early reads memory after that turn is erased', async (t) => {
  const { steps, open, known } = await conversation(t), page = await open();
  page.talk(); page.finish(); await page.speaking(); await page.until(() => steps.includes('saved'), 'saved');
  page.send({ type: 'interrupt', heard: 5 }); page.talk(); page.finish();
  await page.until(() => known.length === 2, 'second reply');
  assert.ok(steps.lastIndexOf('load') > steps.indexOf('forgot')); assert.equal(known[1].recent.length, 0); assert.deepEqual(errors(steps), []);
});

test('a conversation in another tab that saves meanwhile makes this one read again', async (t) => {
  const { steps, open, known } = await conversation(t), first = await open(), second = await open();
  first.talk(); await first.until(() => steps.includes('load'), 'load'); await delay(40);
  second.talk(); second.finish(); await second.until(() => steps.includes('saved'), 'saved');
  first.finish(); await first.until(() => steps.filter((step) => step === 'saved').length === 2, 'both saved');
  assert.equal(known.at(-1)!.version, 1); assert.deepEqual(errors(steps), []);
});
