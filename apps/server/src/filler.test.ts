import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { acceptableLead, createFiller, fallbackLead, withoutReaction } from './filler.ts';
import { createApp } from './app.ts';
import type { LiveTranscriber } from './stt-live.ts';
import type { VoiceProvider } from './voice.ts';

test('a line before the answer is short, new in the conversation and never an assistant tic', () => {
  assert.equal(acceptableLead('  Puts, que chato.  ', []), 'Puts, que chato.');
  assert.equal(acceptableLead('Hmm, boa pergunta…', []), '');
  assert.equal(acceptableLead('Deixa eu verificar isso.', []), '');
  assert.equal(acceptableLead('Good question, honestly.', []), '');
  assert.equal(acceptableLead('Então, sobre o seu chefe, que coisa mais estranha essa história toda', []), '', 'too long');
  assert.equal(acceptableLead('[concorda] Entendi.', []), '');
  assert.equal(acceptableLead('Puts, que chato!', ['Puts, que chato.']), '', 'said before');
  assert.equal(acceptableLead('Puts, imagino.', ['Puts, que chato.']), '', 'starts the same way');
  assert.equal(acceptableLead('Puts, imagino.', ['Puts, que chato.', 'Nossa!', 'Hmm…', 'Opa!']), 'Puts, imagino.', 'the same start is fine further back');
  assert.equal(acceptableLead('Puts, que chato.', ['Puts, que chato.', 'Nossa!', 'Hmm…', 'Opa!']), '', 'the same line never comes back');
  assert.equal(acceptableLead('Nossa, sério?', ['Puts, que chato.']), 'Nossa, sério?');
});

test('an answer after a line does not react again', () => {
  assert.equal(withoutReaction('Entendo, pô. Até saber quem assume, segura a onda.'), 'Até saber quem assume, segura a onda.');
  assert.equal(withoutReaction('[sympathetic] Poxa… nossa! tu pode esperar um pouco.'), '[sympathetic] Tu pode esperar um pouco.');
  assert.equal(withoutReaction('Hmm, I see. You could wait a bit.'), 'You could wait a bit.');
  assert.equal(withoutReaction('Faz sentido ficar perdido agora.'), 'Faz sentido ficar perdido agora.', 'content, not a reaction');
  assert.equal(withoutReaction('Que bom que tu voltou a nadar.'), 'Que bom que tu voltou a nadar.');
  assert.equal(withoutReaction('Entendo, pô.'), 'Entendo, pô.', 'only a reaction: kept');
  assert.equal(withoutReaction('Senta que lá vem história.'), 'Senta que lá vem história.');
});

test('a fallback is said when the line was dropped, does not fit what was finally said, or is in another language', async () => {
  let voiced = 0;
  const filler = createFiller({ write: async () => 'Puts, que chato.', voice: () => { voiced++; } });
  filler.prepare('Meu chefe me demitiu ontem', 'pt'); filler.drop();
  assert.deepEqual(await filler.take('Meu chefe me demitiu ontem', 'pt'), { text: 'Hmm, deixa eu ver…', language: 'pt' }, 'the user went on talking');
  filler.prepare('Meu chefe me demitiu ontem', 'pt'); await delay(5);
  assert.deepEqual(await filler.take('Meu chefe me demitiu ontem, mas no fim das contas foi a melhor coisa que me aconteceu no ano', 'pt'), { text: 'Hmm, deixa eu ver…', language: 'pt' }, 'much more was said after it');
  filler.prepare('Meu chefe me demitiu ontem', 'pt'); await delay(5);
  assert.deepEqual(await filler.take('Meu chefe me demitiu ontem.', 'en'), { text: 'Hmm, let me think…', language: 'en' }, 'another language');
  filler.prepare('Meu chefe me demitiu ontem', 'pt'); await delay(5);
  assert.deepEqual(await filler.take('Meu chefe me demitiu ontem.', 'pt'), { text: 'Puts, que chato.', language: 'pt' });
  assert.equal(voiced, 6, 'three written lines and three fallbacks; the one dropped before it was written is never voiced');
  assert.equal(fallbackLead('pt', ['Hmm…', 'Puts.', 'Então…']), 'Bom, vamos lá…', 'not started like the last three');
  assert.equal(fallbackLead('pt', ['Hmm…', 'Puts.', 'Então…', 'Olha…', 'Bom…']), 'Hmm, deixa eu ver…', 'older ones come back');
});

test('a line that is not ready in time gives way to a fallback, so the answer is not delayed', async () => {
  const filler = createFiller({ write: () => delay(450, 'Puts.'), voice: () => {} });
  filler.prepare('Meu chefe me demitiu ontem', 'pt');
  const from = Date.now();
  assert.deepEqual(await filler.take('Meu chefe me demitiu ontem', 'pt', 50), { text: 'Hmm, deixa eu ver…', language: 'pt' });
  assert.ok(Date.now() - from < 300);
  filler.prepare('Meu chefe me demitiu hoje', 'pt');
  assert.deepEqual(await filler.take('Meu chefe me demitiu hoje', 'pt'), { text: 'Puts.', language: 'pt' }, 'half a second late is still in time');
});

// A conversation through the real server: live transcription, the line, and the answer that continues it.
async function talk(t: TestContext, lines: string[]) {
  let partial: (text: string) => void = () => {}, heard = '';
  const leads: (string | undefined)[] = [], written: string[] = [], said: string[] = [];
  const live: LiveTranscriber = { warm() {}, begin() {}, append() {}, close() {}, finish: async () => ({ text: heard, seconds: 2 }) };
  const voice = { model: 'teste', transcribe: async () => ({ text: heard, seconds: 2 }),
    lead: async (text: string) => { written.push(text); return { text: lines.shift() ?? '', inputTokens: 1, outputTokens: 1, cachedTokens: 0 }; },
    reply: async (_m: unknown, _s: unknown, _c: unknown, _d: unknown, _l: unknown, _on: unknown, lead?: string) => { leads.push(lead);
      return { text: lead ? 'Entendo, pô. A resposta continua aqui. E segue com mais uma frase.' : 'A resposta continua aqui. E segue com mais uma frase.', inputTokens: 1, outputTokens: 1, cachedTokens: 0 }; },
    speak: async (text: string) => { said.push(text); return Buffer.concat([Buffer.alloc(44), Buffer.alloc(200)]); } } as unknown as VoiceProvider;
  const app = await createApp({ voice, liveStt: (onPartial) => { partial = onPartial; return live; } });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const socket = new WebSocket(address.replace('http:', 'ws:') + '/ws'), events: { type: string; state?: string; text?: string; segment?: number }[] = [];
  t.after(async () => { socket.close(); await app.close(); });
  socket.addEventListener('message', (message) => { if (typeof message.data === 'string') events.push(JSON.parse(message.data)); });
  await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
  const send = (message: object) => socket.send(JSON.stringify(message));
  const until = async (done: () => boolean, what: string) => { for (let i = 0; i < 200 && !done(); i++) await delay(10); assert.ok(done(), what); };
  send({ type: 'command', command: 'listen' });
  // One turn: the user talks, goes quiet (or goes on), and the turn ends; the page plays the clone's speech to the end.
  async function turn(text: string, { pause = true, resume = false } = {}) {
    const from = events.length; heard = text;
    send({ type: 'stt-start' }); socket.send(new Uint8Array(4800)); await delay(10); partial(text);
    if (pause) { send({ type: 'user-paused' }); await delay(30); }
    if (resume) { send({ type: 'user-resumed' }); await delay(10); }
    send({ type: 'audio-input', mime: 'audio/webm', seconds: 2 }); socket.send(new Uint8Array(500));
    await until(() => events.slice(from).some((event) => event.type === 'audio-output'), 'speaking');
    for (let segment = 0; segment < 4; segment++) { send({ type: 'playing', segment }); await delay(20); }
    await until(() => events.slice(from).some((event) => event.type === 'speech-end' || (event.type === 'audio-output' && (event as { last?: boolean }).last)), 'whole answer');
    send({ type: 'command', command: 'playback-ended' }); await until(() => events.at(-1)?.state === 'listening', 'listening');
    return events.slice(from).filter((event) => event.type === 'state' && event.state === 'speaking').at(-1)?.text;
  }
  return { turn, leads, written, said };
}

test('a line before the answer is said first and the answer continues it, in every answer, with a fallback for a refused one', async (t) => {
  const { turn, leads, written, said } = await talk(t, ['Puts, que chato.', 'Hmm, sei lá…', 'Puts, entendi.', 'Nossa, sério?']);
  assert.equal(await turn('Oi, tudo bem com você hoje?'), 'A resposta continua aqui. E segue com mais uma frase.', 'the first conversation has none');
  assert.equal(await turn('Meu chefe me demitiu ontem do nada.'), 'Puts, que chato. A resposta continua aqui. E segue com mais uma frase.');
  assert.equal(said[said.indexOf('Puts, que chato.') + 1], 'A resposta continua aqui.', 'voiced before the answer');
  assert.equal(await turn('E agora não sei o que fazer da vida.'), 'Hmm, sei lá… A resposta continua aqui. E segue com mais uma frase.');
  assert.equal(await turn('Acho que vou procurar outra coisa.'), 'Então, olha… A resposta continua aqui. E segue com mais uma frase.', 'the written one starts like a recent one');
  assert.equal(await turn('Recebi uma proposta de outra empresa.'), 'Nossa, sério? A resposta continua aqui. E segue com mais uma frase.');
  assert.deepEqual(leads, [undefined, 'Puts, que chato.', 'Hmm, sei lá…', 'Então, olha…', 'Nossa, sério?']);
  assert.equal(written.length, 4, 'asked before every answer except in the first conversation');
});

test('a fallback when the user went on talking after the pause, or never paused', async (t) => {
  const { turn, leads, written } = await talk(t, ['Puts, que chato.', 'Nossa, sério?']);
  await turn('Oi, tudo bem com você hoje?');
  assert.equal(await turn('Meu chefe me demitiu ontem do nada.', { resume: true }), 'Hmm, deixa eu ver… A resposta continua aqui. E segue com mais uma frase.');
  assert.equal(await turn('Meu chefe me demitiu ontem do nada.', { pause: false }), 'Então, olha… A resposta continua aqui. E segue com mais uma frase.');
  assert.deepEqual(leads, [undefined, 'Hmm, deixa eu ver…', 'Então, olha…']); assert.equal(written.length, 1, 'written during the pause, then dropped');
});
