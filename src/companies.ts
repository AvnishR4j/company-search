// Turns the CSV text into a list of companies. The CSV is the only source of data.

export interface Company {
  number: string;
  name: string;
  oldName: string;
  state: string;
  incorporated: string; // YYYY-MM-DD
  status: string;
  capital: number; // rupees
}

const COLUMNS =
  "company_number,name,old_name,state,incorporated,status,paid_up_capital_inr";

export function parseCompanies(csv: string): Company[] {
  const [header, ...lines] = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  // The file has no quoted fields, so splitting on commas is safe.
  // If its shape ever changes, fail loudly instead of showing wrong data.
  if (header !== COLUMNS) throw new Error("companies.csv has unexpected columns");

  return lines.map((line, i) => {
    const cells = line.split(",").map((cell) => cell.trim());
    if (cells.length !== 7) throw new Error(`companies.csv line ${i + 2} is malformed`);
    const [number, name, oldName, state, incorporated, status, capital] = cells as [
      string, string, string, string, string, string, string,
    ];
    return { number, name, oldName, state, incorporated, status, capital: Number(capital) };
  });
}
