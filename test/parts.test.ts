import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCompanies } from "../src/companies.ts";
import { buildIndex, search } from "../src/search.ts";

const companies = parseCompanies(readFileSync(new URL("../src/companies.csv", import.meta.url), "utf8"));
const index = buildIndex(companies);
const LETTERS = [..."abcdefghijklmnopqrstuvwxyz"];

test("the first letters of any name are found with any one of them wrong", () => {
  const firstWords = new Set(companies.flatMap((c) => [c.name, c.oldName])
    .filter(Boolean).map((name) => name.toLowerCase().match(/[a-z]+/)![0]));
  const missed: string[] = [];
  let tried = 0;
  for (const word of firstWords) {
    for (const length of [3, 4, 5]) {
      const start = word.slice(0, length);
      for (let i = 0; i < length; i++) {
        for (const letter of LETTERS) {
          const typed = start.slice(0, i) + letter + start.slice(i + 1);
          if (typed === "inc" || typed === "opc") continue; // company endings, not slips
          const { matches, corrections } = search(typed, index);
          tried++;
          // With no correction made, the slip spelt part of another name, which is a fair answer.
          const spellsAnother = matches.length > 0 && corrections.length === 0;
          const found = matches.some(({ company }) =>
            `${company.name} ${company.oldName}`.toLowerCase().includes(word));
          if (!found && !spellsAnother) missed.push(`${typed} (${word})`);
        }
      }
    }
  }
  assert.deepEqual(missed.slice(0, 20), [], `${missed.length} of ${tried} missed`);
});
