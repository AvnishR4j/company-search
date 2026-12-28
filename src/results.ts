// Builds the results list. All text is added as text, never as HTML.

import type { Company } from "./companies.ts";
import type { Match, Range } from "./search.ts";

type Child = Node | string;

export function el(tag: string, className = "", ...children: Child[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** Wraps the given letter positions in <mark>. */
export function highlight(text: string, ranges: Range[]): Child[] {
  const out: Child[] = [];
  let at = 0;
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (end <= at) continue;
    const from = Math.max(start, at);
    out.push(text.slice(at, from), el("mark", "", text.slice(from, end)));
    at = end;
  }
  out.push(text.slice(at));
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
}

export const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

function pill(status: string): HTMLElement {
  return el("span", `pill ${status.toLowerCase().replace(/ /g, "-")}`, status);
}

/** A value with a label that only screen readers hear, because the layout makes it clear by eye. */
function fact(label: string, className: string, ...value: Child[]): HTMLElement {
  return el("span", className, el("span", "hidden", `${label}: `), ...value);
}

function oldName({ company, marks }: Match): HTMLElement[] {
  if (!company.oldName) return [];
  return [el("p", "old", "Old name: ", ...highlight(company.oldName, marks.oldName))];
}

/** A company with a name of its own. */
function single(match: Match): HTMLElement {
  const { company, marks } = match;
  return el("li", "card company",
    el("div", "top", el("h3", "", ...highlight(company.name, marks.name)), pill(company.status)),
    el("p", "facts",
      fact("State", "", company.state),
      fact("Incorporated", "date", `Since ${formatDate(company.incorporated)}`),
      fact("Company number", "number", ...highlight(company.number, marks.number)),
      fact("Capital", "capital", `${rupees.format(company.capital)} paid-up`)),
    ...oldName(match));
}

/** Companies that share a name, lined up so dates and numbers can be compared. */
function twins(group: Match[], total: number): HTMLElement {
  const name = group[0]!.company.name;
  const nameMarks = group.find((m) => m.marks.name.length)?.marks.name ?? [];
  const shown = group.length < total ? `, ${group.length} shown here` : "";
  return el("li", "card twins",
    el("div", "top", el("h3", "", ...highlight(name, nameMarks)), el("p", "shared", `${total} companies share this name${shown}`)),
    el("ul", "compare", ...group.map((match) => {
      const { company, marks } = match;
      return el("li", "company",
        fact("Incorporated", "date", formatDate(company.incorporated)),
        fact("Company number", "number", ...highlight(company.number, marks.number)),
        fact("State", "state", company.state),
        pill(company.status),
        fact("Paid-up capital", "capital", rupees.format(company.capital)),
        ...oldName(match));
    })));
}

/** One list item per name. `sharing` says how many companies in the whole list have that name. */
export function renderResults(matches: Match[], sharing: (company: Company) => number): HTMLElement[] {
  const groups = new Map<string, Match[]>();
  for (const match of matches) {
    const group = groups.get(match.company.name);
    if (group) group.push(match);
    else groups.set(match.company.name, [match]);
  }
  return [...groups.values()].map((group) => {
    const total = sharing(group[0]!.company);
    return total > 1 ? twins(group, total) : single(group[0]!);
  });
}

/**
 * Adds more results below the ones already on the page. Rows that stay the same are left alone:
 * rebuilding them makes Safari lose its place and jump to the top.
 */
export function extendResults(list: HTMLElement, items: HTMLElement[]): void {
  items.forEach((item, i) => {
    const current = list.children[i];
    if (!current) list.append(item);
    else if (!current.isEqualNode(item)) current.replaceWith(item); // a shared name gained a company
  });
}
