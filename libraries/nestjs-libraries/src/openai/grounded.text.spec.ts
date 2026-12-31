import { cutText, NO_INVENTION, sameWords, unsupportedFacts, withoutInvention } from './grounded.text';

// All names are made up.
const ENTRY = `Lakeside Coffee opens a second roastery in Adama on 14 March 2026. Lemlem Asfaw, who runs it, says it will employ 40 people.
Biruk designed the building. More at https://lakeside.example/roastery`;

describe('what a post may say', () => {
  it('keeps a post its source backs, with its emoji, line breaks and call to action', () => {
    const post = 'Lakeside Coffee is growing! 🚀\nA second roastery opens in Adama on March 14, 2026.\n\nTry it when you visit.';
    expect(withoutInvention(post, ENTRY)).toBe(post);
  });

  it('takes out the sentence with the invented surname, title, number, date or link', () => {
    expect(withoutInvention('Biruk Tessema designed it. It opens in Adama.', ENTRY)).toBe('It opens in Adama.');
    expect(unsupportedFacts('Lemlem Asfaw, Chief Executive Officer, runs it.', ENTRY)).toEqual(['Chief Executive Officer']);
    expect(unsupportedFacts('It will employ 400 people.', ENTRY)).toEqual(['400']);
    expect(unsupportedFacts('It opens on 15 March 2026.', ENTRY)).toEqual(['15 March 2026']);
    expect(unsupportedFacts('Read more: https://lakeside-coffee.example', ENTRY)).toEqual(['https://lakeside-coffee.example']);
    expect(unsupportedFacts('Read more: https://lakeside.example/roastery', ENTRY)).toEqual([]);
  });

  it('a person who opens the sentence is noticed, a verb is not mistaken for one', () => {
    expect(unsupportedFacts('Samuel approved the plan.', ENTRY)).toEqual(['Samuel']);
    expect(unsupportedFacts('Grab a cup and join us.', ENTRY)).toEqual([]);
  });

  it('a surname that belongs to somebody else in the source does not make a new person', () => {
    expect(unsupportedFacts('Biruk Asfaw designed it.', ENTRY)).toEqual(['Biruk Asfaw']);
  });

  it('nothing is left of a post that is all invention', () => {
    expect(withoutInvention('Samuel Girma won 3 awards in Paris!', ENTRY)).toBe('');
  });

  it('the instruction forbids completing a name', () => {
    expect(NO_INVENTION).toMatch(/Never add or complete a name/);
    expect(NO_INVENTION).not.toMatch(/[{}]/); // it stands inside prompt templates that read {braces} as variables
  });
});

describe('cutting a post without changing it', () => {
  const text = 'One short sentence. Another one that is a little longer than the first! And a third';
  it('keeps every word, in pieces that fit', () => {
    const pieces = cutText(text, 40);
    expect(pieces.every((p) => p.length <= 40)).toBe(true);
    expect(sameWords(pieces, text)).toBe(true);
    expect(pieces[0]).toBe('One short sentence.');
    expect(cutText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });
  it('notices a word that was added, lost or changed', () => {
    expect(sameWords(['One short sentence.', 'Another one'], 'One short sentence. Another one')).toBe(true);
    expect(sameWords(['One short sentence.', 'Another great one'], 'One short sentence. Another one')).toBe(false);
  });
});
