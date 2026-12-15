import test from 'node:test';
import assert from 'node:assert/strict';
import { extractGestures, parseGestureCues } from './gestures.ts';
import { parseServerEvent } from './protocol.ts';

test('marcas de gesto saem da fala e viram posições proporcionais', () => {
  const { text, gestures } = extractGestures('[inclina] Talvez. Depende do que você quer, [ombros] mas [concorda] faz sentido.');
  assert.equal(text, 'Talvez. Depende do que você quer, mas faz sentido.');
  assert.deepEqual(gestures.map((cue) => cue.gesture), ['tilt', 'shrug']);
  assert.equal(gestures[0].at, 0);
  assert.equal(text.slice(Math.round(gestures[1].at * text.length)), 'mas faz sentido.');
});

test('marcas desconhecidas são removidas sem deixar espaços sobrando', () => {
  assert.deepEqual(extractGestures('Isso mesmo [risos].'), { text: 'Isso mesmo.', gestures: [] });
  assert.deepEqual(extractGestures('Sim[concorda]claro'), { text: 'Sim claro', gestures: [{ gesture: 'nod', at: 4 / 9 }] });
  assert.deepEqual(extractGestures('Sem gestos aqui.'), { text: 'Sem gestos aqui.', gestures: [] });
});

test('o protocolo aceita só gestos conhecidos dentro da fala', () => {
  const event = (gestures: unknown) => parseServerEvent(JSON.stringify({ type: 'audio-output', mime: 'audio/wav', gestures }));
  assert.deepEqual(event([{ gesture: 'nod', at: 0.5 }]), { type: 'audio-output', mime: 'audio/wav', gestures: [{ gesture: 'nod', at: 0.5 }] });
  assert.equal(event([{ gesture: 'dance', at: 0.5 }]), null);
  assert.equal(event([{ gesture: 'nod', at: 2 }]), null);
  assert.equal(parseGestureCues([{ gesture: 'nod', at: 0 }, { gesture: 'nod', at: 0.5 }, { gesture: 'nod', at: 1 }]), null);
});

test('[dormir] marca a despedida e não é lida em voz alta', async () => {
  const { wantsSleep } = await import('./gestures.ts');
  assert.equal(wantsSleep('Até amanhã, Enrique. [dormir]'), true);
  assert.equal(wantsSleep('Durma bem hoje, viu?'), false);
  assert.equal(extractGestures('Até amanhã. [dormir]').text, 'Até amanhã.');
});

test('marcas de emoção saem da fala e valem até a próxima marca', async () => {
  const { extractSpeech, emotionAt } = await import('./gestures.ts');
  const speech = extractSpeech('[excited] Que notícia boa! [concorda] Faz sentido. [sympathetic] Mas sinto muito pelo resto.');
  assert.equal(speech.text, 'Que notícia boa! Faz sentido. Mas sinto muito pelo resto.');
  assert.deepEqual(speech.gestures.map((cue) => cue.gesture), ['nod']);
  assert.deepEqual(speech.emotions.map((cue) => cue.emotion), ['excited', 'sympathetic']);
  const total = speech.text.length, end = (part: string) => speech.text.indexOf(part) + part.length;
  assert.equal(emotionAt(speech.emotions, end('Que notícia boa!'), total), 'excited');
  assert.equal(emotionAt(speech.emotions, end('Faz sentido.'), total), 'excited', 'sem marca nova, o tom continua');
  assert.equal(emotionAt(speech.emotions, total, total), 'sympathetic');
  assert.equal(emotionAt([], 10, 20, 'calm'), 'calm', 'o tom da fala anterior passa adiante');
  assert.deepEqual(extractSpeech('[furioso] Sem emoção válida.').emotions, [], 'só emoções da lista');
});
