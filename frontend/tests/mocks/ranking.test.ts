import { describe, expect, it } from 'vitest';
import { IDEAL_MENTEE, idealMentee } from '@/mocks/ideal';
import { cosineScores, mentorDocument, queryTerms, words } from '@/mocks/relevance';

describe('cosine keyword search', () => {
  const docs = new Map([
    [1, mentorDocument({ name: 'Meera Iyer', role: 'Data scientist', organisation: 'Fintech', experience: 'Python and SQL', career: ['Analyst at a bank'], tags: ['Data science', 'Python'] })],
    [2, mentorDocument({ name: 'Lata Nair', role: 'Product manager', organisation: 'Startup', experience: 'Moved from data analysis to product', career: [], tags: ['Product'] })],
    [3, mentorDocument({ name: 'Om Rao', role: 'Lawyer', organisation: 'Firm', experience: '', career: [], tags: [] })],
  ]);

  it('drops stop words and repeats, and keeps symbols that mean something', () => {
    expect(words('The C++ and C# of it')).toEqual(['c++', 'c#']);
    expect(words('!!')).toEqual([]);
    expect(queryTerms('python Python the data')).toEqual(['python', 'data']);
  });

  it('counts the role and tags twice', () => {
    const doc = mentorDocument({ name: 'A', role: 'Chef', organisation: 'B', experience: '', career: ['Cook'], tags: ['Food'] });
    expect(doc.filter((w) => w === 'chef')).toHaveLength(2);
    expect(doc.filter((w) => w === 'food')).toHaveLength(2);
    expect(doc).toContain('cook');
  });

  it('ranks the closer profile higher, between 0 and 1', () => {
    const scores = cosineScores('python data', docs);
    expect(scores.get(1)!).toBeGreaterThan(scores.get(2)!);
    expect(scores.get(2)!).toBeGreaterThan(0);
    expect(scores.get(3)).toBe(0);
    for (const score of scores.values()) expect(score).toBeLessThanOrEqual(1);
  });

  it('matches part of a word', () => {
    expect(cosineScores('analy', docs).get(2)!).toBeGreaterThan(0);
  });

  it('scores nothing for a search of only common words or an empty profile', () => {
    expect([...cosineScores('the and', docs).values()]).toEqual([0, 0, 0]);
    expect(cosineScores('python', new Map([[9, []]])).get(9)).toBe(0);
  });
});

describe('ideal mentee score', () => {
  it('lists what the ideal mentee does', () => {
    expect(IDEAL_MENTEE).toHaveLength(4);
  });

  it('waits until a session is due', () => {
    expect(idealMentee(0, 0, null, 0)).toEqual({ ideal_score: null, ideal_gaps: [] });
  });

  it('gives 100 to the ideal and names the biggest gaps first', () => {
    expect(idealMentee(3, 0, 5, 3)).toEqual({ ideal_score: 100, ideal_gaps: [] });
    expect(idealMentee(4, 0, 4, 4)).toEqual({ ideal_score: 94, ideal_gaps: ['Mentors rate them 4.0 (ideal 5)'] });
    expect(idealMentee(1, 1, null, 0)).toEqual({
      ideal_score: 33,
      ideal_gaps: ['Attended 1 of 2 agreed sessions', 'Gave feedback on 0 of 1 completed sessions'],
    });
  });

  it('counts only what has happened', () => {
    expect(idealMentee(0, 2, null, 0)).toEqual({ ideal_score: 0, ideal_gaps: ['Attended 0 of 2 agreed sessions', '0 completed sessions (ideal 3 or more)'] });
    expect(idealMentee(1, 0, null, 1).ideal_gaps).toEqual(['1 completed session (ideal 3 or more)']);
  });
});
