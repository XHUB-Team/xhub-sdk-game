import { afterEach, describe, expect, it, vi } from 'vitest';
import { titleLetters } from '../../src/web/graphemes.js';

const TITLE = 'e\u0301e\u0301 \u{1F1F7}\u{1F1FA} \u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
const CELLS = ['e\u0301', 'e\u0301', ' ', '\u{1F1F7}\u{1F1FA}', ' ', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'];

afterEach(() => vi.unstubAllGlobals());

describe('titleLetters', () => {
  it('keeps accents, flags and ZWJ emoji whole', () => {
    expect(titleLetters(TITLE)).toEqual(CELLS);
  });

  it('does the same without Intl.Segmenter', () => {
    vi.stubGlobal('Intl', Object.fromEntries(Object.entries(Intl).filter(([k]) => k !== 'Segmenter')));
    expect('Segmenter' in Intl).toBe(false);
    expect(titleLetters(TITLE)).toEqual(CELLS);
  });

  it('leaves right-to-left text in one piece', () => {
    expect(titleLetters('مرحبا بالعالم')).toEqual(['مرحبا بالعالم']);
    expect(titleLetters('שלום עולם')).toHaveLength(1);
  });

  it('treats the presentation forms of Hebrew and Arabic as right-to-left too', () => {
    expect(titleLetters('\uFB2A\uFB2B')).toHaveLength(1);
    expect(titleLetters('\uFB50\uFDFA')).toHaveLength(1);
    expect(titleLetters('\uFE8D\uFEFB')).toHaveLength(1);
  });

  it('uses Intl.Segmenter when it exists: a Hangul syllable of jamo stays whole, which the fallback cannot know', () => {
    const syllable = '\u1100\u1161\u11A8';
    expect(titleLetters(syllable)).toEqual([syllable]);
  });
});
