import { describe, expect, test } from 'bun:test';
import type { TranscriptInterim, TranscriptSegment } from '../types/transcript';
import { formatClock, groupSegments, placeInterims, speakerIndex, speakerName } from './transcript-format';

const seg = (seq: number, over: Partial<TranscriptSegment> = {}): TranscriptSegment => ({
  seq,
  text: `t${seq}`,
  startMs: seq * 1000,
  endMs: seq * 1000 + 900,
  source: 'deepgram',
  speakerKey: 'spk_0',
  speaker: null,
  createdAt: '',
  ...over,
});

describe('formatClock', () => {
  test('formats minutes and hours', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(72_000)).toBe('1:12');
    expect(formatClock(3_725_000)).toBe('1:02:05');
    expect(formatClock(-5)).toBe('0:00');
  });
});

describe('speaker naming', () => {
  test('numbers anonymous speakers from one', () => {
    expect(speakerIndex('spk_0')).toBe(0);
    expect(speakerIndex(null)).toBeNull();
    expect(speakerName({ speaker: null, speakerKey: 'spk_1' })).toBe('Speaker 2');
    expect(speakerName({ speaker: null, speakerKey: null })).toBe('Speaker');
  });

  test('prefers a real name, then the label', () => {
    const speaker = {
      key: 'spk_0',
      participantId: 'p',
      role: 'guest',
      label: 'Interviewer',
      person: { id: 'x', fullName: 'Ada Lovelace', organization: null, jobTitle: null },
    };
    expect(speakerName({ speaker, speakerKey: 'spk_0' })).toBe('Ada Lovelace');
    expect(speakerName({ speaker: { ...speaker, person: { ...speaker.person, fullName: ' ' } }, speakerKey: 'spk_0' })).toBe('Interviewer');
  });
});

describe('groupSegments', () => {
  test('merges consecutive segments of one speaker into a turn', () => {
    const groups = groupSegments([seg(1), seg(2), seg(3, { speakerKey: 'spk_1' }), seg(4)]);
    expect(groups.map((g) => (g.kind === 'speech' ? [g.speakerKey, g.segments.length] : 'gap'))).toEqual([
      ['spk_0', 2],
      ['spk_1', 1],
      ['spk_0', 1],
    ]);
  });

  test('a long pause starts a new turn for the same speaker', () => {
    const groups = groupSegments([seg(1), seg(60)]);
    expect(groups).toHaveLength(2);
  });

  test('a long monologue is split into blocks instead of one wall of text', () => {
    const monologue = Array.from({ length: 20 }, (_, i) => seg(i + 1)); // 20 s of continuous speech
    const spread = Array.from({ length: 20 }, (_, i) => seg(i + 1, { startMs: i * 4000, endMs: i * 4000 + 3500 }));
    expect(groupSegments(monologue)).toHaveLength(1);
    expect(groupSegments(spread).length).toBeGreaterThan(1);
    const total = groupSegments(spread).reduce((n, g) => n + (g.kind === 'speech' ? g.segments.length : 0), 0);
    expect(total).toBe(20);
  });

  test('a gap segment becomes a marker and splits the turn', () => {
    const groups = groupSegments([seg(1), seg(2, { source: 'gap', text: '', speakerKey: null }), seg(3)]);
    expect(groups.map((g) => g.kind)).toEqual(['speech', 'gap', 'speech']);
  });

  test('empty text is dropped and group ids stay stable as segments arrive', () => {
    const before = groupSegments([seg(1), seg(2, { text: '  ' })]);
    const after = groupSegments([seg(1), seg(2, { text: '  ' }), seg(3)]);
    expect(before.map((g) => g.id)).toEqual([1]);
    expect(after.map((g) => g.id)).toEqual([1]);
  });
});

describe('placeInterims', () => {
  const partial = (speakerKey: string | null, text: string, over: Partial<TranscriptInterim> = {}): TranscriptInterim => ({
    speakerKey,
    speaker: null,
    text,
    startMs: 9000,
    endMs: 9500,
    ...over,
  });

  test('continues the newest turn when the same speaker is still talking', () => {
    const segments = [seg(1), seg(2)];
    const groups = groupSegments(segments);
    const { appended, standalone } = placeInterims(groups, [partial('spk_0', ' and then ')], segments);
    expect(appended.get(groups[0]!.id)).toBe('and then');
    expect(standalone).toEqual([]);
  });

  test('starts its own block when another speaker took the last turn, or there is no transcript yet', () => {
    const segments = [seg(1, { speakerKey: 'spk_1' })];
    const groups = groupSegments(segments);
    const { appended, standalone } = placeInterims(groups, [partial('spk_0', 'hello')], segments);
    expect(appended.size).toBe(0);
    expect(standalone).toMatchObject([{ speakerKey: 'spk_0', text: 'hello', name: 'Speaker 1' }]);

    expect(placeInterims([], [partial(null, 'first words')], []).standalone).toHaveLength(1);
  });

  test('borrows a name from the speaker’s earlier lines when the partial carries none', () => {
    const named = {
      key: 'user:a',
      participantId: 'p',
      role: 'host',
      label: null,
      person: { id: 'x', fullName: 'Ada Lovelace', organization: null, jobTitle: null },
    };
    const segments = [seg(1, { speakerKey: 'user:a', speaker: named }), seg(2, { speakerKey: 'user:b' })];
    const groups = groupSegments(segments);
    const { standalone } = placeInterims(groups, [partial('user:a', 'one more thing')], segments);
    expect(standalone[0]?.name).toBe('Ada Lovelace');
  });

  test('ignores blank partial text', () => {
    const { appended, standalone } = placeInterims([], [partial('spk_0', '   ')], []);
    expect(appended.size + standalone.length).toBe(0);
  });
});
