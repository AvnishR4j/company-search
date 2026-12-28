// Random misspelt names. Each seed gives a new set: SEED=42 npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCompanies } from "../src/companies.ts";
import { buildIndex, search } from "../src/search.ts";

const companies = parseCompanies(readFileSync(new URL("../src/companies.csv", import.meta.url), "utf8"));
const index = buildIndex(companies);
const seed = Number(process.env.SEED ?? 1);
const CASES = 1500;

function randomFrom(start: number) {
  let state = start >>> 0;
  return (below: number) => { // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** Letters people swap when they write a name the way they hear it. */
const SOUNDS: [string, string][] = [
  ["ph", "f"], ["f", "ph"], ["k", "c"], ["c", "k"], ["ch", "sh"], ["y", "i"], ["iy", "y"], ["i", "ee"],
  ["ee", "i"], ["aa", "a"], ["a", "aa"], ["a", "e"], ["a", "u"], ["o", "u"], ["u", "oo"], ["v", "w"],
  ["w", "v"], ["z", "s"], ["s", "z"], ["dh", "d"], ["th", "t"], ["sh", "s"], ["ll", "l"], ["ea", "ee"],
];

function soundItOut(word: string, random: (below: number) => number): string {
  const fitting = SOUNDS.filter(([from]) => word.includes(from));
  if (!fitting.length) return word;
  const [from, to] = fitting[random(fitting.length)]!;
  return word.replace(from, to);
}

function slip(word: string, random: (below: number) => number): string {
  const i = random(word.length);
  const letter = String.fromCharCode(97 + random(26));
  return [
    word.slice(0, i) + word.slice(i + 1),
    word.slice(0, i) + letter + word.slice(i),
    word.slice(0, i) + letter + word.slice(i + 1),
    word.slice(0, i) + (word[i + 1] ?? "") + word[i] + word.slice(i + 2),
  ][random(4)]!;
}

type Change = (words: string[], random: (below: number) => number) => string;
const KINDS: Record<string, Change> = {
  "one word spelt by sound": (words, random) => {
    const i = random(words.length);
    return words.with(i, soundItOut(words[i]!, random)).join(" ");
  },
  "every word spelt by sound": (words, random) => words.map((w) => soundItOut(w, random)).join(" "),
  "a slip in every word": (words, random) => words.map((w) => slip(w, random)).join(" "),
  "a slip, with an ending": (words, random) =>
    `${words.with(0, slip(words[0]!, random)).join(" ")} ${["pvt ltd", "Pvt. Ltd.", "limited", "prvt lmt"][random(4)]}`,
  "run together with a slip": (words, random) => slip(words.join(""), random),
  "first word only, with a slip": (words, random) => slip(words[0]!, random),
};

const cores = new Map<string, Set<string>>(); // "bluepeak foods" -> numbers of companies that have or had that name
for (const c of companies) {
  for (const name of [c.name, c.oldName]) {
    const core = name.toLowerCase().replace(/[^a-z ]/g, " ").split(" ")
      .filter((w) => w && !["private", "limited", "india", "pvt", "ltd"].includes(w)).join(" ");
    if (core) cores.set(core, (cores.get(core) ?? new Set()).add(c.number));
  }
}

for (const [kind, change] of Object.entries(KINDS)) {
  test(`random names: ${kind} (seed ${seed})`, (t) => {
    const random = randomFrom(seed);
    const all = [...cores];
    const missed: string[] = [];
    // A name should be on the first page, but one word alone can fit more than 25 companies.
    const limit = kind.startsWith("first word only") ? Infinity : 25;
    for (let n = 0; n < CASES; n++) {
      const [core, numbers] = all[random(all.length)]!;
      const typed = change(core.split(" "), random);
      if (!search(typed, index).matches.slice(0, limit).some((m) => numbers.has(m.company.number))) missed.push(`${typed} (${core})`);
    }
    t.diagnostic(`${CASES - missed.length} of ${CASES} found`);
    assert.deepEqual(missed.slice(0, 20), [], `${missed.length} missed`);
  });
}
