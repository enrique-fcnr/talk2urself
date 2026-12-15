import { test } from 'node:test';
import assert from 'node:assert/strict';
import { softEnding } from './soft-end.ts';

const loud = (samples: number) => { const pcm = Buffer.alloc(samples * 2); for (let i = 0; i < samples; i++) pcm.writeInt16LE(10000, i * 2); return pcm; };

test('a line ends by fading out into a short breath, with all of its audio passed on in order', () => {
  const out: Buffer[] = [], soft = softEnding((pcm) => out.push(pcm), { rate: 1000, holdMs: 100, fadeMs: 50, breathMs: 20 });
  const line = loud(250); soft.push(line.subarray(0, 300)); soft.push(line.subarray(300, 401)); soft.push(line.subarray(401));
  assert.ok(out.every((pcm) => pcm.length % 2 === 0), 'whole samples only');
  assert.equal(Buffer.concat(out).length, 150 * 2, 'the last 100 ms are held back');
  soft.end();
  const all = Buffer.concat(out), samples = all.length / 2;
  assert.equal(samples, 250 + 20, 'everything said, then the breath');
  const at = (i: number) => all.readInt16LE(i * 2);
  assert.equal(at(199), 10000, 'untouched before the fade');
  assert.ok(at(210) < 10000 && at(210) > at(240) && at(240) > 0, 'fading down');
  assert.equal(at(249), 0, 'silent at the end of the line');
  for (let i = 250; i < samples; i++) assert.equal(at(i), 0);
});

test('a line shorter than the held moment still fades and ends', () => {
  const out: Buffer[] = [], soft = softEnding((pcm) => out.push(pcm), { rate: 1000, holdMs: 100, fadeMs: 50, breathMs: 10 });
  soft.push(loud(30)); assert.equal(out.length, 0);
  soft.end();
  const all = Buffer.concat(out);
  assert.equal(all.length / 2, 40); assert.equal(all.readInt16LE(29 * 2), 0); assert.ok(all.readInt16LE(0) < 10000);
});

test('a part in the middle of an answer goes out unchanged, and the last part fades without a breath', () => {
  const middle: Buffer[] = [], soft = softEnding((pcm) => middle.push(pcm), { rate: 1000, holdMs: 100, fadeMs: 50 });
  const line = loud(200); soft.push(line); soft.end({ fade: false, breath: false });
  assert.deepEqual(Buffer.concat(middle), line, 'every sample as it was');
  assert.equal(soft.sentMs, 200);
  const last: Buffer[] = [], end = softEnding((pcm) => last.push(pcm), { rate: 1000, holdMs: 100, fadeMs: 50 });
  end.push(loud(200)); end.end({ breath: false });
  const all = Buffer.concat(last);
  assert.equal(all.length / 2, 200, 'no breath after it'); assert.equal(all.readInt16LE(199 * 2), 0); assert.equal(all.readInt16LE(149 * 2), 10000);
});
