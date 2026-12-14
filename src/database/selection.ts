/** What a read returns: plain columns, and rows of related tables (found through foreign keys). */
export interface RelationSelection {
  readonly relation: string;
  readonly alias: string;
  /** `!inner`: rows without a match are left out. */
  readonly inner: boolean;
  readonly selection: Selection;
}

export interface Selection {
  readonly all: boolean;
  /** Only valid inside a relation: `relation(count)`. */
  readonly items: readonly (
    | { readonly kind: "column"; readonly column: string; readonly alias: string }
    | ({ readonly kind: "relation" } & RelationSelection)
  )[];
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

function splitItems(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of text) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      items.push(current);
      current = "";
    } else current += character;
  }
  if (depth !== 0) throw new Error("Unbalanced column list.");
  items.push(current);
  return items;
}

export function parseSelection(text: string): Selection {
  const items: Selection["items"][number][] = [];
  let all = false;
  for (const raw of splitItems(text.replace(/\s+/gu, ""))) {
    if (raw === "*") {
      all = true;
      continue;
    }
    const relation = /^(?:([A-Za-z0-9_]+):)?([A-Za-z0-9_]+)(!inner)?\((.*)\)$/u.exec(raw);
    if (relation) {
      items.push({
        kind: "relation",
        alias: relation[1] ?? relation[2]!,
        relation: relation[2]!,
        inner: relation[3] !== undefined,
        selection: parseSelection(relation[4]!),
      });
      continue;
    }
    const [first, second] = raw.split(":");
    const column = second ?? first!;
    const alias = first!;
    if (!NAME.test(column) || !NAME.test(alias) || raw.split(":").length > 2)
      throw new Error("Unreadable column list.");
    items.push({ kind: "column", column, alias });
  }
  return { all, items };
}
