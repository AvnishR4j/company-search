# Company search

A search page over 600 made-up companies. It finds a company from part of its name, an old name or its number, even when misspelt.

Live page: https://company-search-jade.vercel.app

```
npm install
npm run dev      # open the page locally
npm test         # check the search
SEED=42 npm test # the same, with a new set of random misspellings
npm run build    # make the files to host, in dist/
```

## How it fits together

`companies.csv` → `companies.ts` reads it → `search.ts` ranks matches (using `spelling.ts`) → `results.ts` draws them → `main.ts` connects it all to the search box and filters. `jump.ts` runs the arrows to the top and bottom of the page.

There is no server: the list is small enough to load with the page.

## Order of results

1. Company number
2. Exact name, ignoring case, punctuation and endings such as "Pvt Ltd"
3. Exact old name
4. Part of a name, then part of an old name
5. Corrected spelling, used only when a word as typed leads nowhere. A short part of a name counts too, so "glue" finds Bluepeak
6. A state or status typed with the name, such as "manthan kerala", used only when nothing else fits
