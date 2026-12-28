// The search itself. It knows nothing about the page, so it can be tested alone.
//
//   typed text -> terms (cleaned, spelling fixed) -> score every company -> ranked matches

import type { Company } from "./companies.ts";
import { editDistance, misspellingDistance, misspeltPartDistance } from "./spelling.ts";

export const MAX_QUERY = 100;

/** Start and end positions of the letters to highlight. */
export type Range = [start: number, end: number];

export interface Match {
  company: Company;
  score: number;
  marks: { name: Range[]; oldName: Range[]; number: Range[] };
}

export interface SearchResult {
  matches: Match[];
  /** Words that no company uses, with the real words searched instead. */
  corrections: { typed: string; used: string[] }[];
  /** States and statuses typed along with the name, such as "Kerala". */
  within: string[];
  /** Names worth offering when nothing matched. */
  suggestions: string[];
}

interface Word {
  text: string;
  start: number;
  end: number;
}

interface Field {
  words: Word[];
  core: string[]; // the words that set this name apart, without "Private Limited" and so on
}

interface Entry {
  company: Company;
  name: Field;
  oldName: Field | null;
}

export interface Index {
  entries: Entry[];
  vocabulary: string[]; // every core word used in a current or old name
}

interface Term {
  text: string;
  kind: "word" | "number" | "filler";
  /** Could still turn into "Private", "Limited" or "India", so it must not rule companies out. */
  optional: boolean;
  /** For misspelt words: real word -> how far off the typed one was. */
  fixes: Map<string, number> | null;
}

// ---------- Cleaning text ----------

const SAME_AS = new Map(Object.entries({
  pvt: "private", prvt: "private", pvtltd: "private limited",
  ltd: "limited", lmt: "limited", lmtd: "limited", co: "company",
}));
const FILLER = [
  "private", "limited", "india", "company", "llp", "opc", "public", "corporation", "inc", "the", "and",
];
const FILLER_SPELLINGS = [...FILLER, "pvt", "ltd"];

function toWords(text: string): Word[] {
  // Accents are dropped one letter at a time so that positions still fit the original text.
  const plain = Array.from(text, (ch) => {
    const base = ch.normalize("NFD")[0]!.toLowerCase();
    return base.length === ch.length ? base : ch;
  }).join("");
  return [...plain.matchAll(/[a-z0-9]+/g)].map((m) => ({
    text: SAME_AS.get(m[0]) ?? m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** Removes what comes along when text is pasted, and labels written in front of a name or number. */
function tidy(query: string): string {
  return query
    .replace(/%20|&nbsp;/gi, " ") // spaces copied from a link or a web page's code
    .normalize("NFKD") // full-width letters to plain ones, accents to separate marks
    .replace(/[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufeff]/g, "") // those marks, and invisible characters
    .replace(/\b(?:[a-z]\.){2,}/gi, (initials) => `${initials.replaceAll(".", "")} `) // "P.V.T."
    .replace(/^\W*(?:m\s*\/\s*s|messrs)\b/i, "")
    .replace(/^\W*(?:cin|company|reg|registration|no|number|\W)+\b(?=\W*[a-z]?\d)/i, "")
    .trim();
}

function toField(text: string): Field {
  const words = toWords(text);
  return { words, core: words.map((w) => w.text).filter((w) => !FILLER.includes(w)) };
}

export function buildIndex(companies: Company[]): Index {
  const entries = companies.map((company) => ({
    company,
    name: toField(company.name),
    oldName: company.oldName ? toField(company.oldName) : null,
  }));
  const vocabulary = new Set<string>();
  for (const { name, oldName } of entries) {
    for (const word of [...name.core, ...(oldName?.core ?? [])]) vocabulary.add(word);
  }
  return { entries, vocabulary: [...vocabulary] };
}

// ---------- Understanding what was typed ----------

/** 1 for the same word, less for the start of a word, less again for the middle. 0 is no match. */
function literalMatch(typed: string, word: string): number {
  if (typed === word) return 1;
  if (word.startsWith(typed)) return 0.9;
  if (typed.length >= 3 && word.includes(typed)) return 0.7;
  return 0;
}

/** "manthanlogistics" -> ["manthan", "logistics"], or null if it is not made of known words. */
function splitJoined(text: string, vocabulary: string[]): string[] | null {
  for (const word of [...vocabulary, ...FILLER_SPELLINGS]) {
    if (word.length < 3 || !text.startsWith(word)) continue;
    const rest = text.slice(word.length);
    if (!rest) return [word];
    if (rest.length >= 3 && [...vocabulary, ...FILLER].some((w) => w.startsWith(rest))) {
      return [word, rest];
    }
    const more = splitJoined(rest, vocabulary);
    if (more) return [word, ...more];
  }
  return null;
}

function findFixes(
  typed: string, words: string[], distanceTo = misspellingDistance,
): Map<string, number> | null {
  const fixes = new Map<string, number>();
  for (const word of words) {
    const distance = distanceTo(typed, word);
    if (distance !== null) fixes.set(word, distance);
  }
  return fixes.size ? fixes : null;
}

function toTerms(query: string, vocabulary: string[]): Term[] {
  const queue = toWords(query).flatMap((w) => w.text.split(" "));
  const isKnown = (text: string) => vocabulary.some((word) => literalMatch(text, word) > 0);
  const joins = (text: string) => isKnown(text) || findFixes(text, vocabulary) !== null;
  const terms: Term[] = [];

  while (queue.length) {
    const text = queue.shift()!;
    const isLast = queue.length === 0;
    const add = (kind: Term["kind"], extra: Partial<Term> = {}) =>
      terms.push({ text, kind, optional: false, fixes: null, ...extra });

    if (/\d/.test(text)) { add("number"); continue; }
    if (text === "p" && queue[0] === "limited") { queue.unshift("private"); continue; } // "(P) Ltd"
    if (FILLER.includes(text)) { add("filler"); continue; }

    const startsFiller = FILLER_SPELLINGS.some((word) => word.startsWith(text));
    if (isKnown(text)) { add("word", { optional: startsFiller && (isLast || text === "p") }); continue; }
    if (startsFiller) { add("filler"); continue; }

    const parts = splitJoined(text, vocabulary);
    if (parts && parts.length > 1) {
      queue.unshift(...parts.map((p) => SAME_AS.get(p) ?? p));
      continue;
    }

    const fixes = findFixes(text, vocabulary);
    // One name typed as two words, one of them wrong: "blu peek" -> "blupeek" -> Bluepeak
    const before = terms.at(-1);
    if (!fixes && before?.kind === "word" && joins(before.text + text)) {
      terms.pop();
      queue.unshift(before.text + text);
      continue;
    }
    if (!fixes && queue[0] && !/\d/.test(queue[0]) && joins(text + queue[0])) {
      queue[0] = text + queue[0];
      continue;
    }
    if (!fixes && findFixes(text, ["private", "limited"])) { add("filler"); continue; }
    add("word", { fixes });
  }
  return terms;
}

// ---------- Scoring ----------

function scoreWord(term: Term, word: string): number {
  const literal = literalMatch(term.text, word);
  if (literal || !term.fixes) return literal;
  const distance = term.fixes.get(word);
  return distance === undefined ? 0 : 0.6 - distance * 0.1;
}

function scoreField(terms: Term[], field: Field): { score: number; marks: Range[] } | null {
  const marks: Range[] = [];
  const matchedCore = new Set<string>();
  const needed = terms.filter((t) => t.kind === "word" && !t.optional);
  let points = 0;
  let misspelt = false;

  for (const term of terms) {
    let best = 0;
    let bestWord: Word | undefined;
    for (const word of field.words) {
      const s = scoreWord(term, word.text);
      if (s > best) { best = s; bestWord = word; }
    }
    if (!bestWord) {
      // Nothing but filler typed ("private limited")? Then the filler has to match.
      if (needed.length === 0 || needed.includes(term)) return null;
      continue;
    }
    const literal = literalMatch(term.text, bestWord.text) > 0;
    if (!literal) misspelt = true;
    // Highlight the letters typed; for a misspelling or "Pvt", the whole word.
    const at = literal ? bestWord.text.indexOf(term.text) : 0;
    const sameLength = bestWord.end - bestWord.start === bestWord.text.length;
    marks.push(literal && sameLength
      ? [bestWord.start + at, bestWord.start + at + term.text.length]
      : [bestWord.start, bestWord.end]);
    if (term.kind === "word") {
      points += best;
      matchedCore.add(bestWord.text);
    }
  }

  const words = terms.filter((t) => t.kind === "word");
  const typedCore = words.map((t) => t.text).join(" ");
  const complete = typedCore === field.core.join(" ");
  const average = words.length ? points / words.length : 0;
  const coverage = field.core.length ? matchedCore.size / field.core.length : 0;
  const startsWithFirst = words[0] && scoreWord(words[0], field.core[0] ?? "") > 0;

  let score = complete ? 850 : 600 + average * 50 + coverage * 30 + (startsWithFirst ? 20 : 0);
  if (misspelt) score -= 300;

  // "India" always counts as a small difference; "Private" only if some ending was typed.
  const typedFiller = terms.filter((t) => t.kind === "filler").map((t) => t.text);
  const has = (w: string) => field.words.some((x) => x.text === w);
  if (has("india") !== typedFiller.includes("india")) score -= 10;
  if (typedFiller.includes("limited") && has("private") !== typedFiller.includes("private")) score -= 5;
  return { score, marks };
}

function scoreEntry(terms: Term[], entry: Entry): Match | null {
  const { company } = entry;
  const marks: Match["marks"] = { name: [], oldName: [], number: [] };
  const nameTerms: Term[] = [];
  let numberScore = 0;

  for (const term of terms) {
    if (term.kind !== "number") { nameTerms.push(term); continue; }
    const at = company.number.toLowerCase().indexOf(term.text);
    if (at < 0) return null;
    marks.number.push([at, at + term.text.length]);
    const atAnEdge = at === 0 || at + term.text.length === company.number.length;
    numberScore = Math.max(numberScore, atAnEdge ? 950 : 900);
  }
  if (!nameTerms.length) return { company, score: numberScore, marks };

  const name = scoreField(nameTerms, entry.name);
  const old = entry.oldName && scoreField(nameTerms, entry.oldName);
  if (name) marks.name = name.marks;
  if (old) marks.oldName = old.marks;
  if (!name && !old) return null;
  // An old name ranks just below a current name that matches equally well.
  return { company, score: Math.max(name?.score ?? 0, (old?.score ?? 0) - 50), marks };
}

/** O and 0, or I and 1, are easily mistaken for each other. */
function lookAlike(number: string): string {
  return number.replace(/O/g, "0").replace(/[IL]/g, "1");
}

/** How far the typed text is from the number, or from its beginning or end if only part was typed. */
function numberDistance(typed: string, number: string): number | null {
  const ends = [number, number.slice(0, typed.length), number.slice(-typed.length)];
  const distance = Math.min(...ends.map((part) => editDistance(typed, part).whole));
  return distance <= (typed.length >= 15 ? 2 : 1) ? distance : null;
}

/** The whole query read as a company number, allowing spaces, dashes and a slip or two. */
function matchNumber(query: string, index: Index): { matches: Match[]; exact: boolean } {
  const typed = query.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/\d/.test(typed)) return { matches: [], exact: true };
  const matches: Match[] = [];
  const close: { match: Match; distance: number }[] = [];
  for (const { company } of index.entries) {
    const at = company.number.indexOf(typed);
    if (at >= 0) {
      const atAnEdge = at === 0 || at + typed.length === company.number.length;
      const score = typed === company.number ? 1000 : atAnEdge ? 950 : 900;
      matches.push({ company, score, marks: { name: [], oldName: [], number: [[at, at + typed.length]] } });
    } else if (typed.length >= 6 && typed.length <= 25) {
      const distance = numberDistance(lookAlike(typed), lookAlike(company.number));
      const all: Range = [0, company.number.length];
      if (distance !== null) {
        close.push({ distance, match: { company, score: 400, marks: { name: [], oldName: [], number: [all] } } });
      }
    }
  }
  if (matches.length) return { matches, exact: true };
  const nearest = Math.min(...close.map((c) => c.distance));
  return { matches: close.filter((c) => c.distance === nearest).map((c) => c.match), exact: false };
}

// ---------- Suggestions when nothing matches ----------

function pairs(text: string): Set<string> {
  return new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, i) => text.slice(i, i + 2)));
}

function suggestNames(terms: Term[], index: Index): string[] {
  const words = terms.filter((t) => t.kind === "word");
  if (!words.length) return [];
  const typedPairs = pairs(words.map((t) => t.text).join(""));
  const best = new Map<string, number>();
  for (const { company, name } of index.entries) {
    const matched = words.reduce((sum, term) => {
      const best = Math.max(0, ...name.core.map((word) => scoreWord(term, word)));
      return sum + (best >= 0.4 ? best : 0); // weak guesses are not worth offering
    }, 0);
    const namePairs = pairs(name.core.join(""));
    const shared = [...typedPairs].filter((p) => namePairs.has(p)).length;
    const alike = (2 * shared) / (typedPairs.size + namePairs.size || 1);
    if (matched === 0 && alike < 0.4) continue;
    best.set(company.name, matched + alike);
  }
  return [...best].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([n]) => n);
}

// ---------- Searching by name ----------

/**
 * The same text with its spaces moved, for names split or run together by mistake:
 * "chandi ka" -> "chandika", "jldharatrading" -> "jldhara trading". Most believable first.
 */
function respace(query: string, vocabulary: string[]): string[] {
  const typed = toWords(query).map((w) => w.text);
  const closest = (text: string) => Math.min(...(findFixes(text, vocabulary)?.values() ?? [Infinity]));
  const options: { words: string[]; distance: number }[] = [];
  typed.forEach((word, i) => {
    const next = typed[i + 1];
    if (next && !FILLER.includes(next)) {
      options.push({ words: typed.toSpliced(i, 2, word + next), distance: closest(word + next) });
    }
    for (let at = 3; at <= word.length - 3; at++) {
      const parts = [word.slice(0, at), word.slice(at)];
      const distance = closest(parts[0]!) + closest(parts[1]!);
      options.push({ words: typed.toSpliced(i, 1, ...parts), distance });
    }
  });
  return options.filter((o) => o.distance <= 2.5).sort((a, b) => a.distance - b.distance)
    .slice(0, 8).map((o) => o.words.join(" "));
}

/** Tries the plainest reading of the text first, and a looser one only while nothing matches. */
function findByName(text: string, index: Index): { terms: Term[]; matches: Match[] } {
  const score = (terms: Term[]) => ({
    terms,
    matches: terms.length ? index.entries.flatMap((entry) => scoreEntry(terms, entry) ?? []) : [],
  });
  const refix = (terms: Term[], distanceTo = misspellingDistance) => score(terms.map((t) =>
    t.kind === "word" && !t.fixes ? { ...t, fixes: findFixes(t.text, index.vocabulary, distanceTo) } : t));

  const plain = score(toTerms(text, index.vocabulary));
  if (plain.matches.length) return plain;

  // A slip can still look like a real word: "Quillon Aro" (Agro) also fits "Aarohan".
  // So before giving up, treat every word as a possible misspelling.
  const misspelt = refix(plain.terms);
  if (misspelt.matches.length) return misspelt;

  for (const option of respace(text, index.vocabulary)) {
    const respaced = refix(toTerms(option, index.vocabulary));
    if (respaced.matches.length) return respaced;
  }

  // Last try: a short part of a name with a slip in it, like "glue" for Bluepeak.
  const part = refix(misspelt.terms, misspeltPartDistance);
  return part.matches.length ? part : misspelt;
}

/** Finds a state or status among the typed words, allowing a slip, and says where it is. */
function findPlace(typed: string[], values: Set<string>): { value: string; at: number; length: number } | null {
  const allowed = (word: string) => (word.length >= 8 ? 2 : word.length >= 5 ? 1 : 0);
  let best: { value: string; at: number; length: number; distance: number } | null = null;
  for (const value of values) {
    const words = value.toLowerCase().split(" ");
    for (let at = 0; at + words.length <= typed.length; at++) {
      const distances = words.map((word, i) =>
        word === "strike" && typed[at + i] === "struck" ? 0 : editDistance(typed[at + i]!, word).whole);
      if (distances.some((d, i) => d > allowed(words[i]!))) continue;
      const distance = distances.reduce((a, b) => a + b);
      if (!best || distance < best.distance) best = { value, at, length: words.length, distance };
    }
  }
  return best;
}

/** Reads "manthan kerala" as the name "manthan" among companies in Kerala. */
function findWithin(text: string, index: Index): { terms: Term[]; matches: Match[]; within: string[] } | null {
  const words = toWords(text).map((w) => w.text);
  let entries = index.entries;
  const within: string[] = [];
  for (const field of ["state", "status"] as const) {
    const place = findPlace(words, new Set(index.entries.map((e) => e.company[field])));
    if (!place) continue;
    within.push(place.value);
    words.splice(place.at, place.length);
    if (words[place.at - 1] === "in") words.splice(place.at - 1, 1);
    entries = entries.filter((e) => e.company[field] === place.value);
  }
  if (!within.length) return null;
  if (words.length) return { ...findByName(words.join(" "), { ...index, entries }), within };
  const marks = { name: [], oldName: [], number: [] };
  return { terms: [], matches: entries.map(({ company }) => ({ company, score: 0, marks })), within };
}

// ---------- Entry point ----------

export function byName(a: Company, b: Company): number {
  return a.name.localeCompare(b.name) || a.incorporated.localeCompare(b.incorporated);
}

/** True when the text holds something we can search for. */
export function isSearchable(query: string): boolean {
  return toWords(tidy(query)).length > 0;
}

export function search(query: string, index: Index): SearchResult {
  const text = tidy(query.trim().slice(0, MAX_QUERY));
  const number = matchNumber(text, index);
  let matches = number.matches;
  let corrections: SearchResult["corrections"] = [];
  let terms: Term[] = [];
  let within: string[] = [];

  if (matches.length && !number.exact) {
    corrections = [{ typed: text, used: matches.map((m) => m.company.number) }];
  } else if (!matches.length) {
    ({ terms, matches } = findByName(text, index));
    const narrowed = matches.length ? null : findWithin(text, index);
    if (narrowed?.matches.length) ({ terms, matches, within } = narrowed);
    // "(India)" and "India" score the same, so let the exact punctuation decide.
    for (const m of matches) if (m.company.name.toLowerCase() === text.toLowerCase()) m.score += 1;
    const shown = new Set(matches.flatMap(({ company }) =>
      toWords(`${company.name} ${company.oldName}`).map((w) => w.text)));
    corrections = terms.flatMap(({ text: typed, fixes }) => {
      if (fixes?.has(typed)) return []; // spelt right all along
      const used = [...(fixes ?? [])].sort((a, b) => a[1] - b[1]).map(([w]) => w).filter((w) => shown.has(w));
      return used.length ? [{ typed, used }] : [];
    });
  }

  matches.sort((a, b) => b.score - a.score || byName(a.company, b.company));
  return { matches, corrections, within, suggestions: matches.length ? [] : suggestNames(terms, index) };
}
