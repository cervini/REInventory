import { adjectives, nouns, verbs, generateJoinCode } from '../utils/codeGenerator';

describe('codeGenerator', () => {
  test('contains 150 unique lowercase words in each word list', () => {
    for (const list of [adjectives, nouns, verbs]) {
      expect(list).toHaveLength(150);
      expect(new Set(list).size).toBe(150);
      list.forEach(word => {
        expect(word).toMatch(/^[a-z]+$/);
      });
    }
  });

  test('generates a three-part lowercase join code from the lists', () => {
    const code = generateJoinCode();
    const parts = code.split('-');
    expect(parts).toHaveLength(3);
    expect(adjectives).toContain(parts[0]);
    expect(nouns).toContain(parts[1]);
    expect(verbs).toContain(parts[2]);
  });
});
