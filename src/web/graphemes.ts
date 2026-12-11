const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

const CLUSTER = /[\u{1F1E6}-\u{1F1FF}]{2}|\P{M}(?:\p{M}|\uFE0F|\u200D\P{M})*/gu;

export function titleLetters(text: string): string[] {
  if (RTL.test(text)) return [text];
  if ('Segmenter' in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment);
  }
  return text.match(CLUSTER) ?? [];
}
