// Connects the page to the search: reads the search box and filters, then draws the results.

import "@fontsource-variable/anek-latin";
import "./style.css";
import csv from "./companies.csv?raw";
import { parseCompanies, type Company } from "./companies.ts";
import { setUpJumps } from "./jump.ts";
import { el, extendResults, renderResults } from "./results.ts";
import { buildIndex, byName, isSearchable, MAX_QUERY, search, type Match, type SearchResult } from "./search.ts";

const PAGE_SIZE = 25;

const companies = parseCompanies(csv).sort(byName);
const index = buildIndex(companies);
const states = [...new Set(companies.map((c) => c.state))].sort();
const statuses = ["Active", ...[...new Set(companies.map((c) => c.status))].filter((s) => s !== "Active").sort()];
const nameCounts = new Map<string, number>();
for (const { name } of companies) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = $<HTMLInputElement>("q");
const filters = $<HTMLDetailsElement>("filters");
const more = $<HTMLButtonElement>("more");

let visible = PAGE_SIZE;
const chosenStates = new Set<string>();
const chosenStatuses = new Set<string>();

const everything: SearchResult = {
  matches: companies.map((company) => ({ company, score: 0, marks: { name: [], oldName: [], number: [] } })),
  corrections: [],
  within: [],
  suggestions: [],
};

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const capitalise = (word: string) => word[0]!.toUpperCase() + word.slice(1);

function shorten(text: string): string {
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

interface Tick {
  value: string;
  box: HTMLInputElement;
  count: HTMLElement;
}

/** Adds one tick box per value. They are made once, so ticking never loses the keyboard's place. */
function makeTicks(parent: HTMLElement, values: string[], chosen: Set<string>): Tick[] {
  return values.map((value) => {
    const box = document.createElement("input");
    box.type = "checkbox";
    const count = el("span", "n");
    parent.append(el("label", "tick", box, el("span", "", value), count));
    box.addEventListener("change", () => {
      if (box.checked) chosen.add(value);
      else chosen.delete(value);
      update();
    });
    return { value, box, count };
  });
}

/** Shows how many of the current matches each tick box would leave. */
function updateTicks(ticks: Tick[], chosen: Set<string>, count: (value: string) => number): void {
  for (const { value, box, count: label } of ticks) {
    const n = count(value);
    box.checked = chosen.has(value);
    label.textContent = String(n);
    box.parentElement!.classList.toggle("none", n === 0 && !box.checked);
  }
}

/** The chosen filters, each removable from beside the results. */
function chips(withClear: boolean): HTMLElement[] {
  const all = [chosenStatuses, chosenStates].flatMap((chosen) => [...chosen].map((value) => ({ chosen, value })));
  if (!all.length) return [];
  const nodes = all.map(({ chosen, value }) => {
    const chip = button(value, () => { chosen.delete(value); update(); $("count").focus(); });
    chip.className = "chip";
    chip.setAttribute("aria-label", `Remove ${value} filter`);
    return chip;
  });
  if (!withClear) return nodes; // the "nothing found" message has its own button
  const clear = button("Clear filters", () => { clearFilters(); $("count").focus(); });
  clear.className = "link";
  return [...nodes, clear];
}

function button(text: string, onClick: () => void): HTMLElement {
  const node = el("button", "suggestion", text);
  node.setAttribute("type", "button");
  node.addEventListener("click", onClick);
  return node;
}

function setQuery(text: string): void {
  input.value = text;
  update();
  input.focus();
}

function clearFilters(): void {
  chosenStates.clear();
  chosenStatuses.clear();
  update();
}

/** Says why nothing is shown and what to do about it. */
function emptyMessage(query: string, result: SearchResult): HTMLElement[] {
  if (result.matches.length) {
    const n = plural(result.matches.length, "company matches", "companies match");
    return [
      el("p", "", `${n} without the filters.`),
      button("Clear filters", () => { clearFilters(); input.focus(); }),
    ];
  }
  if (!isSearchable(query)) {
    return [el("p", "", "Use English letters or numbers, the way the name is registered.")];
  }
  const tips = el("ul", "tips",
    el("li", "", "Try just one word of the name, the one you’re surest of."),
    el("li", "", "Leave out people and products. Only company names, numbers and states are searched."),
    el("li", "", "If you have the company number, its last six digits are enough."),
  );
  if (!result.suggestions.length) return [tips];
  return [
    el("p", "", "Did you mean one of these?"),
    el("div", "suggestions", ...result.suggestions.map((name) => button(name, () => setQuery(name)))),
    tips,
  ];
}

function noteText(query: string, { corrections, within, matches }: SearchResult): string {
  const notes: string[] = [];
  if (query.length > MAX_QUERY) notes.push(`Only the first ${MAX_QUERY} characters were searched.`);
  if (corrections.some(({ typed }) => /\d/.test(typed))) {
    notes.push(`No company has exactly this number. ${matches.length === 1 ? "This is" : "These are"} the closest.`);
  } else if (corrections.length) {
    const fixes = corrections.map(({ typed, used }) =>
      `“${shorten(typed)}” to ${used.slice(0, 3).map(capitalise).join(" or ")}`);
    notes.push(`Spelling corrected: ${fixes.join(", ")}.`);
  }
  if (within.length) notes.push(`Only showing: ${within.join(", ")}.`);
  return notes.join(" ");
}

/** `adding` keeps the companies already listed and puts the next ones below them. */
function render(adding = false): void {
  const query = input.value.trim();
  const result = query ? search(query, index) : everything;

  const inState = (m: Match) => !chosenStates.size || chosenStates.has(m.company.state);
  const inStatus = (m: Match) => !chosenStatuses.size || chosenStatuses.has(m.company.status);
  const matches = result.matches.filter((m) => inState(m) && inStatus(m));
  const page = matches.slice(0, visible);

  const countWhere = (test: (m: Match) => boolean) => result.matches.filter(test).length;
  updateTicks(stateTicks, chosenStates, (s) => countWhere((m) => m.company.state === s && inStatus(m)));
  updateTicks(statusTicks, chosenStatuses, (s) => countWhere((m) => m.company.status === s && inState(m)));

  $("count").textContent = matches.length
    ? query
      ? `${plural(matches.length, "company matches", "companies match")} “${shorten(query)}”`
      : `${plural(matches.length, "company", "companies")}, A to Z`
    : query
      ? `No company matches “${shorten(query)}”${result.matches.length ? " with these filters" : ""}`
      : "No company fits these filters";
  $("note").textContent = matches.length ? noteText(query, result) : "";

  const items = renderResults(page, (c: Company) => nameCounts.get(c.name)!);
  if (adding) extendResults($("results"), items);
  else $("results").replaceChildren(...items);
  $("results").hidden = matches.length === 0;
  $("chips").replaceChildren(...chips(matches.length > 0));
  const active = chosenStates.size + chosenStatuses.size;
  $("filters-label").textContent = active ? `Filters (${active})` : "Filters";
  $("empty").hidden = matches.length > 0;
  $("empty").replaceChildren(...(matches.length ? [] : emptyMessage(query, result)));

  const left = matches.length - page.length;
  more.hidden = left === 0;
  more.textContent = `Show ${Math.min(left, PAGE_SIZE)} more`;
  $("clear").hidden = input.value === "";
}

let addressTimer = 0;

/** Keeps the search in the address, so a result can be bookmarked or sent to someone. */
function saveToAddress(): void {
  const params = new URLSearchParams();
  if (input.value.trim()) params.set("q", input.value.trim().slice(0, MAX_QUERY));
  for (const state of chosenStates) params.append("state", state);
  for (const status of chosenStatuses) params.append("status", status);
  clearTimeout(addressTimer);
  try {
    history.replaceState(null, "", params.size ? `?${params}` : location.pathname);
  } catch {
    // Safari allows only so many changes in a few seconds, so try again a little later.
    addressTimer = window.setTimeout(saveToAddress, 2000);
  }
}

function update(): void {
  visible = PAGE_SIZE;
  render();
  clearTimeout(addressTimer);
  addressTimer = window.setTimeout(saveToAddress, 200); // once typing pauses
}

window.addEventListener("pagehide", saveToAddress);

const params = new URLSearchParams(location.search);
input.value = params.get("q") ?? "";
for (const state of params.getAll("state")) if (states.includes(state)) chosenStates.add(state);
for (const status of params.getAll("status")) if (statuses.includes(status)) chosenStatuses.add(status);
const stateTicks = makeTicks($("states"), states, chosenStates);
const statusTicks = makeTicks($("statuses"), statuses, chosenStatuses);

// Beside the results on a laptop, folded behind a button on a phone.
const roomy = matchMedia("(min-width: 901px)");
filters.open = roomy.matches;
roomy.addEventListener("change", () => { filters.open = roomy.matches; });

input.addEventListener("input", update);
$("clear").addEventListener("click", () => setQuery(""));
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  input.blur(); // results are already showing; this closes a phone's keyboard
});
more.addEventListener("click", () => {
  const place = scrollY;
  $("results").querySelector("[tabindex]")?.removeAttribute("tabindex"); // from the last time
  const firstNew = visible;
  visible += PAGE_SIZE;
  render(true);
  // Keep keyboard and screen reader users where the new companies begin.
  const row = document.querySelectorAll<HTMLElement>(".company")[firstNew];
  row?.setAttribute("tabindex", "-1");
  row?.focus({ preventScroll: true });
  if (scrollY !== place) scrollTo(0, place);
});

render();
setUpJumps($("to-top"), $("to-bottom"));
if (matchMedia("(pointer: fine)").matches) input.focus({ preventScroll: true });
