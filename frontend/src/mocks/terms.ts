import { singularize } from 'inflection';
import words from './terms.json';

// Mirrors the backend's app/modules/tags/terms.py. terms.json is an identical copy of its word lists.
const keepFinalS = new Set(words.keep_final_s);
const aliases = new Map(Object.entries(words.aliases));
const casing = new Map(Object.entries(words.casing));

function singular(word: string): string {
  if (keepFinalS.has(word) || !/^[a-z]{3,}s$/.test(word) || /(ics|ops|js)$/.test(word)) return word;
  return word === 'analyses' ? 'analysis' : singularize(word);
}

/** One spelling for the interests and skills students add: "neural  networks" → "Neural network", "ML" → "Machine learning". */
export function termName(raw: string): string {
  const typed = raw.normalize('NFKC').trim().toLowerCase().split(/\s+/);
  typed.push(singular(typed.pop() ?? ''));
  const phrase = typed.join(' ');
  const canonical = (aliases.get(phrase) ?? phrase).split(' ');
  const label = canonical.map((word) => casing.get(word) ?? word).join(' ');
  return casing.has(canonical[0] ?? '') ? label : label.slice(0, 1).toUpperCase() + label.slice(1);
}
