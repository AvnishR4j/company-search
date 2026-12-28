import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCompanies } from "../src/companies.ts";
import { buildIndex, search } from "../src/search.ts";

const companies = parseCompanies(readFileSync(new URL("../src/companies.csv", import.meta.url), "utf8"));
const index = buildIndex(companies);
const find = (query: string) => search(query, index);
const names = (query: string) => find(query).matches.map((m) => m.company.name);

test("every company survives any single slip in any word of its name", () => {
  const cores = new Set(companies.map((c) => c.name.replace(/ (\(?India\)?|Private|Limited)/g, "")));
  const missed: string[] = [];
  let tried = 0;
  for (const core of cores) {
    const words = core.split(" ");
    words.forEach((word, w) => {
      for (let i = 0; i < word.length; i++) {
        for (const slip of [
          word.slice(0, i) + word.slice(i + 1), // missed letter
          word.slice(0, i) + word[i] + word.slice(i), // doubled letter
          word.slice(0, i) + "e" + word.slice(i + 1), // wrong letter
          word.slice(0, i) + (word[i + 1] ?? "") + word[i] + word.slice(i + 2), // swapped letters
        ]) {
          tried++;
          const typed = words.with(w, slip).join(" ");
          if (!names(typed).slice(0, 25).some((n) => n.startsWith(core))) missed.push(typed);
        }
      }
    });
  }
  assert.deepEqual(missed.slice(0, 20), [], `${missed.length} of ${tried} missed`);
});
