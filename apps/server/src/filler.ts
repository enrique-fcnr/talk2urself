import { setTimeout as delay } from 'node:timers/promises';
import type { SpeechLanguage } from './speech-language.ts';
import type { SpeechEmotion } from '../../../shared/gestures.ts';

// A short line the clone says between the end of the user's speech and the first sentence of its answer, so the
// conversation does not fall silent while the answer is written: a reaction ("Puts, dois meses…"), a word picked up
// from what was said, or a hesitation before a hard question. It is written and voiced during the silence that ends
// the user's turn, from the live transcription, and is thrown away if they go on talking.
export type Lead = { text: string; language: SpeechLanguage; emotion?: SpeechEmotion };
export type FillerOptions = {
  // Writes the line, or '' when none fits (a simple question, a goodbye).
  write: (heard: string, language: SpeechLanguage, used: string[], signal: AbortSignal) => Promise<string | { text: string; emotion?: SpeechEmotion }>;
  // Starts voicing it ahead of time.
  voice: (lead: Lead, signal: AbortSignal) => unknown;
  // Why a line was not said (for the development log): none fit, it was refused, late, in another language, or written
  // from too little of what was said.
  onSkip?: (reason: 'none' | 'refused' | 'late' | 'language' | 'longer' | 'unprepared' | 'fallback', detail?: Record<string, string | number>) => void;
  // One answer in this many, at most (1: before every answer).
  every?: number;
  // True while no line may be said at all (the very first conversation, where the clone introduces itself).
  silent?: () => boolean;
};

// Said when the written line is missing, late, refused or no longer fits: short and neutral, so it suits anything the
// answer says next. Voiced on the spot like any other line, never pre-recorded.
const fallbackLines: Record<SpeechLanguage, string[]> = {
  // Two parts, so the voice carries on into the second and leaves it open, instead of a bare "Hmm…" that stops dead.
  pt: ['Hmm, deixa eu ver…', 'Então, olha…', 'Bom, vamos lá…', 'Pois é, então…', 'Olha, assim…', 'Ah, tá, então…', 'É, então…'],
  en: ['Hmm, let me think…', 'So, well…', 'Okay, so…', 'Well, let\'s see…', 'Right, so…', 'Yeah, so…'],
};
// The first fallback that does not start like one of the last three lines.
export function fallbackLead(language: SpeechLanguage, used: string[]): string {
  const recent = new Set(used.slice(-3).map((said) => simplify(said).split(' ')[0]));
  return fallbackLines[language].find((line) => !recent.has(simplify(line).split(' ')[0])) ?? fallbackLines[language][0];
}
// What reads as an assistant's tic or promises an action the clone will not take.
const banned = /\b(boa pergunta|ótima pergunta|excelente pergunta|good question|great question|vou (verificar|buscar|consultar|checar|pesquisar)|deixa eu (verificar|buscar|consultar|checar|pesquisar)|let me (check|look|search|find))\b/iu;
const simplify = (text: string) => text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/gu, '').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();

// The line as written by the model, if it can be said: short, never said before in this conversation, not started like
// one of the last few, and free of the banned phrases.
export function acceptableLead(text: string, used: string[]): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line || line.length > 70 || line.split(' ').length > 10 || /[[\]{}<>]/u.test(line) || banned.test(line)) return '';
  // Starting the same way close together ("Puts, que chato." then "Puts, imagino.") already sounds like a tic.
  const opening = simplify(line).split(' ')[0];
  if (used.some((said) => simplify(said) === simplify(line)) || used.slice(-3).some((said) => simplify(said).split(' ')[0] === opening)) return '';
  return line;
}

// After a line, the answer must not react again ("Teu chefe vai sair…" then "Entendo, pô. …"). The model is told so, but
// sometimes does it anyway: a reaction at the very start of the answer is taken out, keeping any voice or gesture marks
// before it. An answer that is only a reaction is left as it is.
const reaction = /^((?:\s*\[[^\]]*\]\s*)*)(?:(?:entendo|entendi|poxa|nossa|puts|caramba|eita|opa|ah+|oh+|hm+|hum|uhum|sei|pô|po|cara|olha|imagino|sério|serio|que bom|que legal|que chato|que pena|i see|got it|wow|oh no|yeah|right)(?:,?\s*(?:pô|po|cara|véi|vei|mesmo|viu|man))*\s*[,.!?…—–-]+\s*)+/iu;
export function withoutReaction(raw: string): string {
  const match = reaction.exec(raw);
  if (!match) return raw;
  const rest = raw.slice(match[0].length);
  if (!/\p{L}/u.test(rest)) return raw;
  return match[1] + rest.charAt(0).toLocaleUpperCase('pt-BR') + rest.slice(1);
}

export function createFiller({ write, voice, every = 1, onSkip, silent }: FillerOptions) {
  // since: answers given since the last line (it may be said again once it reaches every - 1).
  let since = every - 1, pending: { heard: string; language: SpeechLanguage; controller: AbortController; lead: Promise<Lead | undefined>; text?: string; done?: boolean } | undefined;
  const used: string[] = [];
  function drop() { pending?.controller.abort(); pending = undefined; }
  return {
    get due() { return since >= every - 1; },
    // The user went quiet: the line is written and voiced now, in case this is the end of their turn.
    prepare(heard: string, language: SpeechLanguage) {
      if (since < every - 1 || heard.length < 12 || (pending && pending.heard === heard) || silent?.()) return;
      drop();
      const controller = new AbortController(), item = { heard, language, controller } as NonNullable<typeof pending>;
      item.lead = write(heard, language, [...used], controller.signal).then((written) => {
        const raw = typeof written === 'string' ? { text: written } : written, text = acceptableLead(raw.text, used);
        item.done = true;
        if (!text && !controller.signal.aborted) onSkip?.(raw.text ? 'refused' : 'none', { written: raw.text.slice(0, 80) });
        if (!text || controller.signal.aborted) return undefined;
        const lead: Lead = { text, language, ...(raw.emotion ? { emotion: raw.emotion } : {}) };
        voice(lead, controller.signal);
        return lead;
      }).catch(() => undefined);
      pending = item;
    },
    // The user went on talking.
    drop,
    // The turn ended with this text: the line, if it was ready in time and still fits what was finally said, or else a
    // short fallback voiced now. Waiting for it costs little: the answer is written while the line is being said.
    async take(heard: string, language: SpeechLanguage, waitMs = 600): Promise<Lead | undefined> {
      const item = pending; pending = undefined;
      if (since < every - 1 || silent?.()) { item?.controller.abort(); return undefined; }
      const fallback = (): Lead => {
        const lead: Lead = { text: fallbackLead(language, used), language };
        voice(lead, new AbortController().signal);
        return lead;
      };
      if (!item) { onSkip?.('unprepared'); return fallback(); }
      const stop = new AbortController();
      const lead = await Promise.race([item.lead, delay(waitMs, undefined, { signal: stop.signal }).catch(() => undefined)]);
      stop.abort();
      // Written from a different language, or before a good part of what the user said: it may not fit.
      if (!lead || lead.language !== language || heard.length > item.heard.length + 40) {
        if (!lead && item.done) onSkip?.('fallback');
        if (lead) onSkip?.(lead.language !== language ? 'language' : 'longer', { paused: item.heard.length, final: heard.length });
        else if (!item.done) onSkip?.('late', { waitedMs: waitMs });
        item.controller.abort(); return fallback();
      }
      return lead;
    },
    // An answer was given, with or without a line before it.
    answered(lead?: Lead) { if (lead) { used.push(lead.text); since = 0; } else since++; },
    reset() { drop(); },
  };
}
