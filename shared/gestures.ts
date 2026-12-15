// Gestures the reply can request while Kelly speaks. Marks are removed before speech synthesis.
export const speechGestures = ['nod', 'shrug', 'tilt'] as const;
export type SpeechGesture = (typeof speechGestures)[number];
// `at` is the mark's position in the spoken text, from 0 (start) to 1 (end).
export type GestureCue = { gesture: SpeechGesture; at: number };
export const maxGestureCues = 2;
const marks: Record<string, SpeechGesture> = { concorda: 'nod', ombros: 'shrug', inclina: 'tilt' };
const markPattern = /\s*\[(\p{L}{2,20})\]\s*/gu;

// [dormir]: the user said goodbye; the clone falls asleep once this reply has been heard (the mark is removed like any other).
export const wantsSleep = (reply: string) => /\[dormir\]/iu.test(reply);

// The tone of voice the reply can ask for, from where its mark is to the next one: every emotion Cartesia's voice takes.
export const speechEmotions = ['neutral', 'happy', 'excited', 'enthusiastic', 'elated', 'euphoric', 'triumphant', 'amazed', 'surprised', 'flirtatious',
  'curious', 'content', 'peaceful', 'serene', 'calm', 'grateful', 'affectionate', 'trust', 'sympathetic', 'anticipation', 'mysterious', 'angry', 'mad',
  'outraged', 'frustrated', 'agitated', 'threatened', 'disgusted', 'contempt', 'envious', 'sarcastic', 'ironic', 'sad', 'dejected', 'melancholic',
  'disappointed', 'hurt', 'guilty', 'bored', 'tired', 'rejected', 'nostalgic', 'wistful', 'apologetic', 'hesitant', 'insecure', 'confused', 'resigned',
  'anxious', 'panicked', 'alarmed', 'scared', 'proud', 'confident', 'distant', 'skeptical', 'contemplative', 'determined'] as const;
export type SpeechEmotion = (typeof speechEmotions)[number];
// `at`: like a gesture's, the mark's position in the spoken text, from 0 to 1.
export type EmotionCue = { emotion: SpeechEmotion; at: number };
const emotionNames = new Set<string>(speechEmotions);

// Unknown bracketed words such as [risos] are removed too, so the voice never reads them aloud.
export function extractGestures(reply: string): { text: string; gestures: GestureCue[] } {
  const { text, gestures } = extractSpeech(reply);
  return { text, gestures };
}
// The spoken text with its gestures and changes of tone.
export function extractSpeech(reply: string): { text: string; gestures: GestureCue[]; emotions: EmotionCue[] } {
  let text = '', last = 0;
  const found: { gesture: SpeechGesture; offset: number }[] = [], tones: { emotion: SpeechEmotion; offset: number }[] = [];
  for (const match of reply.matchAll(markPattern)) {
    text += reply.slice(last, match.index);
    last = match.index + match[0].length;
    // Keep one space between the words the mark separated, but none before punctuation.
    if (text && last < reply.length && !/^[.,;:!?…)]/.test(reply.slice(last))) text += ' ';
    const gesture = marks[match[1].toLowerCase()];
    if (gesture && found.length < maxGestureCues) found.push({ gesture, offset: text.length });
    const tone = match[1].toLowerCase();
    if (emotionNames.has(tone)) tones.push({ emotion: tone as SpeechEmotion, offset: text.length });
  }
  text += reply.slice(last);
  const length = Math.max(text.length, 1);
  const lead = text.length - text.trimStart().length, at = (offset: number) => Math.min(1, Math.max(0, offset - lead) / length);
  return { text: text.trim(), gestures: found.map(({ gesture, offset }) => ({ gesture, at: Math.min(1, offset / length) })), emotions: tones.map(({ emotion, offset }) => ({ emotion, at: at(offset) })) };
}

// The tone a stretch of speech (from..to of a text this long) is said in: the last mark before its end, or the one
// carried over from earlier speech.
export function emotionAt(emotions: EmotionCue[], to: number, total: number, carried?: SpeechEmotion): SpeechEmotion | undefined {
  let tone = carried;
  for (const { emotion, at } of emotions) if (at * total < to) tone = emotion;
  return tone;
}

export function parseGestureCues(value: unknown): GestureCue[] | null {
  if (!Array.isArray(value) || value.length > maxGestureCues) return null;
  const cues: GestureCue[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return null;
    const { gesture, at } = item as Record<string, unknown>;
    if (!speechGestures.some((name) => name === gesture) || typeof at !== 'number' || !Number.isFinite(at) || at < 0 || at > 1) return null;
    cues.push({ gesture: gesture as SpeechGesture, at });
  }
  return cues;
}
