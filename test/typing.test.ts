import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCompanies } from "../src/companies.ts";
import { buildIndex, search } from "../src/search.ts";

const companies = parseCompanies(readFileSync(new URL("../src/companies.csv", import.meta.url), "utf8"));
const index = buildIndex(companies);
const find = (query: string) => search(query, index);

test("typing a name letter by letter never loses the company", () => {
  for (const c of companies) {
    for (let i = 1; i <= c.name.length; i++) {
      const typed = c.name.slice(0, i);
      assert.ok(find(typed).matches.some((m) => m.company === c), `"${typed}" lost ${c.name}`);
    }
  }
});
