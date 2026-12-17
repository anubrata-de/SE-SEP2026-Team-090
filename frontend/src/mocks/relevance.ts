/**
 * Ranking a keyword search by cosine similarity (TF-IDF), as backend/app/modules/discovery/relevance.py does.
 *
 * Each mentor is a document of their name, role, organisation, experience, career path and tags; the role and the
 * tags count twice. A searched word matches any document word that contains it. cos(θ) = q·d / (|q| |d|), with
 * tf-idf(w, d) = (1 + ln tf) × idf(w) and idf(w) = ln((1 + N) / (1 + df(w))) + 1 over the N documents.
 */

const WORD = /[a-z0-9+#]+/g;

/** Too common to say anything about a mentor; never part of a search's score. */
export const STOP_WORDS = new Set(
  'a an and are as at be by for from has have i in is it me my of on or our the to was we with you your'.split(' '),
);

export function words(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? []).filter((word) => !STOP_WORDS.has(word));
}

/** The searched words, each once, in order. */
export function queryTerms(query: string): string[] {
  return [...new Set(words(query))];
}

export function mentorDocument(parts: {
  name: string;
  role: string;
  organisation: string;
  experience: string;
  career: string[];
  tags: string[];
}): string[] {
  const tags = parts.tags.join(' ');
  const weighted = [parts.role, parts.role, tags, tags];
  return words([parts.name, parts.organisation, parts.experience, ...parts.career, ...weighted].join(' '));
}

const containing = (term: string, doc: string[]) => doc.filter((word) => word.includes(term)).length;

/** cos(θ) between the query and each document, from 0 to 1. */
export function cosineScores(query: string, documents: Map<number, string[]>): Map<number, number> {
  const terms = queryTerms(query);
  const scores = new Map<number, number>();
  if (!terms.length) {
    for (const key of documents.keys()) scores.set(key, 0);
    return scores;
  }
  const total = documents.size;
  const idf = (df: number) => Math.log((1 + total) / (1 + df)) + 1;
  const vocabulary = new Map<string, number>();
  for (const doc of documents.values()) for (const word of new Set(doc)) vocabulary.set(word, (vocabulary.get(word) ?? 0) + 1);
  const weight = new Map(terms.map((term) => [term, idf([...documents.values()].filter((doc) => containing(term, doc)).length)]));
  const queryNorm = Math.sqrt([...weight.values()].reduce((sum, w) => sum + w * w, 0));
  for (const [key, doc] of documents) {
    const tf = new Map<string, number>();
    for (const word of doc) tf.set(word, (tf.get(word) ?? 0) + 1);
    let docNorm = 0;
    for (const [word, n] of tf) docNorm += ((1 + Math.log(n)) * idf(vocabulary.get(word)!)) ** 2;
    docNorm = Math.sqrt(docNorm);
    let dot = 0;
    for (const term of terms) {
      const found = containing(term, doc);
      if (found) dot += weight.get(term)! ** 2 * (1 + Math.log(found));
    }
    scores.set(key, docNorm ? Math.min(1, dot / (queryNorm * docNorm)) : 0);
  }
  return scores;
}
