// How far apart two words are, counting typing slips and sound-alike spellings.

/** Rewrites common sound-alikes to one form: "Zefirus" and "Zephyrus" both become "sefirus". */
function soundAlike(word: string): string {
  return word
    .replace(/ph/g, "f")
    .replace(/ck|c|q/g, "k")
    .replace(/w/g, "v")
    .replace(/z/g, "s")
    .replace(/ee|ea|y/g, "i")
    .replace(/oo|ou/g, "u")
    .replace(/([bdgjkt])h/g, "$1")
    .replace(/(.)\1+/g, "$1");
}

/**
 * Counts the letters to add, remove, change or swap to turn `typed` into `word`.
 * `whole` compares the full word. `start` compares only the beginning of it,
 * which is what matters while someone is still typing.
 */
export function editDistance(typed: string, word: string): { whole: number; start: number } {
  let beforeLast: number[] = [];
  let last = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      const same = typed[i - 1] === word[j - 1];
      let best = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) {
        best = Math.min(best, beforeLast[j - 2]! + 1);
      }
      row.push(best);
    }
    beforeLast = last;
    last = row;
  }
  return { whole: last[word.length]!, start: Math.min(...last) };
}

/** Longer words leave room for more slips before they stop being recognisable. */
function slipsAllowed(length: number): number {
  return length >= 6 ? 2 : length >= 3 ? 1 : -1;
}

/** Stricter for unfinished words, because a few letters could be the start of anything. */
function slipsAllowedAtStart(length: number): number {
  return length >= 7 ? 2 : length >= 5 ? 1 : length === 4 ? 0 : -1;
}

/** Returns a distance if `typed` is a believable misspelling of `word`, otherwise null. */
export function misspellingDistance(typed: string, word: string): number | null {
  const options: number[] = [];
  const compare = (a: string, b: string, penalty: number) => {
    const { whole, start } = editDistance(a, b);
    if (whole <= slipsAllowed(a.length)) options.push(whole + penalty);
    if (start <= slipsAllowedAtStart(a.length)) options.push(start + penalty + 0.5);
  };
  compare(typed, word, 0);
  compare(soundAlike(typed), soundAlike(word), 0.5);
  return options.length ? Math.min(...options) : null;
}

/**
 * For a short piece of a name with one slip in it: "glue" for the start of Bluepeak,
 * or "peek" for the end of it. So few letters fit many words, so this is only
 * worth asking when nothing else matched.
 */
export function misspeltPartDistance(typed: string, word: string): number | null {
  if (typed.length < 3) return null;
  if (editDistance(typed, word).start <= 1) return 1.5;
  if (typed.length < 4) return null;
  for (let at = 1; at <= word.length - 3; at++) {
    if (editDistance(typed, word.slice(at)).start <= 1) return 2;
  }
  return null;
}
