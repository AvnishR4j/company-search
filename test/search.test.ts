import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCompanies } from "../src/companies.ts";
import { buildIndex, search } from "../src/search.ts";

const companies = parseCompanies(readFileSync(new URL("../src/companies.csv", import.meta.url), "utf8"));
const index = buildIndex(companies);
const find = (query: string) => search(query, index);
const names = (query: string) => find(query).matches.map((m) => m.company.name);

test("loads all 600 companies", () => assert.equal(companies.length, 600));

test("every company is found by its own number, name and old name", () => {
  for (const c of companies) {
    assert.equal(find(c.number).matches[0]?.company, c);
    assert.equal(names(c.name)[0], c.name);
    if (c.oldName) {
      const top = find(c.oldName).matches.slice(0, 10);
      assert.ok(top.some((m) => m.company === c), `${c.oldName} should find ${c.name}`);
    }
  }
});

test("spelling by sound, joined words and split words", () => {
  assert.match(names("Cauveria trading")[0]!, /^Kaveriya Trading/);
  assert.match(names("zefirus")[0]!, /^Zephyrus/);
  assert.match(names("bluepeakinfra")[0]!, /^Bluepeak Infra/);
  assert.match(names("blu peek infra")[0]!, /^Bluepeak Infra/);
  assert.match(names("chandi ka textiles")[0]!, /^Chandika Textiles/);
  assert.match(names("jldharatrading")[0]!, /^Jaldhara Trading/);
  assert.match(names("lotus feild helthcare")[0]!, /^Lotusfield Healthcare/);
});

test("a short part of a name can be misspelt", () => {
  for (const typed of ["glue", "bluu", "bleu", "peek", "glue infra", "india bluu"]) {
    const found = names(typed);
    assert.ok(found.length > 0 && found.every((_, i) => {
      const { name, oldName } = find(typed).matches[i]!.company;
      return /Bluepeak/.test(name + oldName);
    }), typed);
  }
});

test("only words that were misspelt are reported as corrected", () => {
  assert.deepEqual(find("glue infra").corrections, [{ typed: "glue", used: ["bluepeak"] }]);
  assert.deepEqual(find("chandi ka textiles").corrections, []);
});

test("endings can be typed any way, or half typed", () => {
  for (const ending of ["Pvt Ltd", "pvt. ltd.", "Prvt Lmt", "(P) Ltd", "private limited", "privat limted", "pv", "PRIVATE LIM"]) {
    assert.match(names(`manthan logistics ${ending}`)[0]!, /^Manthan Logistics (Private )?Limited$/, ending);
  }
});

test("all five companies called Manthan Logistics Private Limited come first", () => {
  const top = names("manthan logistics pvt ltd").slice(0, 5);
  assert.deepEqual(new Set(top), new Set(["Manthan Logistics Private Limited"]));
});

test("company numbers work in part, with spaces and with a slip", () => {
  const number = "U16488TG1997PTC100685";
  for (const typed of ["100685", "u16488 tg1997 ptc100685", "U16488TG1997PTC1OO685", "U16488TG1997PTC10685"]) {
    assert.equal(find(typed).matches[0]?.company.number, number, typed);
  }
});

test("unrelated text finds nothing", () => {
  for (const typed of ["abc", "google", "reliance", "tata motors", "zzzz", "qwerty", "!!!", "", "   ", "मंथन", "x".repeat(9999), "999999999", "<script>alert(1)</script>", "a".repeat(100)]) {
    assert.equal(find(typed).matches.length, 0, typed.slice(0, 30));
  }
});

test("a real word with a wrong one offers close names", () => {
  const result = find("manthan banana");
  assert.equal(result.matches.length, 0);
  assert.match(result.suggestions[0]!, /^Manthan/);
});

test("highlight positions point at the matching letters", () => {
  const match = find("logis manthan").matches[0]!;
  const marked = match.marks.name.map(([a, b]) => match.company.name.slice(a, b));
  assert.deepEqual(marked, ["Logis", "Manthan"]);
});
