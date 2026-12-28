import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCompanies } from "../src/companies.ts";
import { buildIndex, search } from "../src/search.ts";

const companies = parseCompanies(readFileSync(new URL("../src/companies.csv", import.meta.url), "utf8"));
const index = buildIndex(companies);
const find = (query: string) => search(query, index);
const sample = companies.filter((_, i) => i % 23 === 0);

test("words that mean something to JavaScript are ordinary words here", () => {
  for (const word of Object.getOwnPropertyNames(Object.prototype)) assert.doesNotThrow(() => find(word), word);
  assert.equal(find("constructor").matches.length, 0);
});

test("a number is found with a label, in another script's letters, or with O for 0", () => {
  for (const c of sample) {
    for (const typed of [`CIN: ${c.number}`, `Company No. ${c.number}`, c.number.replaceAll("0", "O"),
      c.number.replace(/./g, (x) => String.fromCharCode(x.charCodeAt(0) + 0xfee0))]) {
      assert.equal(find(typed).matches[0]?.company, c, typed);
    }
  }
});

test("one wrong digit in the last six still finds the company", () => {
  for (const c of sample) {
    const digits = c.number.slice(-6);
    const typed = digits.slice(0, 3) + ((Number(digits[3]) + 5) % 10) + digits.slice(4);
    assert.ok(find(typed).matches.some((m) => m.company === c), typed);
  }
});

test("names pasted from letters and web pages are found", () => {
  for (const c of sample) {
    for (const typed of [`M/s. ${c.name}`, `Messrs ${c.name}`, [...c.name].join("\u200b"),
      c.name.replaceAll("a", "\u00e1"), c.name.replaceAll(" ", "\u00a0"), c.name.replaceAll(" ", "%20")]) {
      assert.ok(find(typed).matches.some((m) => m.company === c), typed);
    }
  }
});

test("a state or status typed with the name narrows the results", () => {
  for (const c of sample) {
    for (const typed of [`${c.name} ${c.state}`, `${c.name} in ${c.state}`, `${c.name} ${c.status}`]) {
      const { matches } = find(typed);
      assert.ok(matches.some((m) => m.company === c), typed);
    }
  }
  const kerala = find("manthan kerela");
  assert.deepEqual(kerala.within, ["Kerala"]);
  assert.ok(kerala.matches.every((m) => m.company.state === "Kerala" && m.company.name.startsWith("Manthan")));
  assert.deepEqual(find("struck off").within, ["Strike Off"]);
});
