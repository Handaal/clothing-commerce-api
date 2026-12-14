/**
 * The filter language the repositories use: one comparison, or a tree of them built by `.or("…")`.
 * The text form is `column.operator.value`, nested with `and(…)` / `or(…)`, for example
 * `created_at.lt.2026-01-01,and(created_at.eq.2026-01-01,id.lt.5)`.
 */
export type Operator = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "like" | "ilike" | "is" | "in";

export interface Comparison {
  readonly kind: "comparison";
  readonly column: string;
  readonly operator: Operator;
  readonly negated: boolean;
  readonly value: string | null | readonly string[];
}

export interface FilterGroup {
  readonly kind: "and" | "or";
  readonly negated: boolean;
  readonly items: readonly Filter[];
}

export type Filter = Comparison | FilterGroup;

const OPERATORS: ReadonlySet<string> = new Set<Operator>([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "like",
  "ilike",
  "is",
  "in",
]);

function isOperator(value: string): value is Operator {
  return OPERATORS.has(value);
}

/** Splits on commas that are outside quotes and parentheses. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      current += character;
      if (character === "\\" && index + 1 < text.length) current += text[++index]!;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') quoted = true;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth < 0) throw new Error("Unbalanced parentheses in filter.");
    if (character === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += character;
  }
  if (depth !== 0 || quoted) throw new Error("Unbalanced filter expression.");
  parts.push(current);
  return parts;
}

function unquote(value: string): string {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) return value;
  return value.slice(1, -1).replace(/\\(.)/gsu, "$1");
}

/** `is` takes only these words, so they can be written into the SQL text safely. */
export function normalizeIsValue(value: string | null): string | null {
  const word = value === null ? "null" : value.toLowerCase();
  if (word === "null") return null;
  if (word === "true" || word === "false" || word === "unknown") return word;
  throw new Error("An `is` filter accepts only null, true, false or unknown.");
}

function parseItem(text: string): Filter {
  let rest = text.trim();
  let negated = false;
  if (/^not\.(and|or)\(/u.test(rest)) {
    negated = true;
    rest = rest.slice(4);
  }
  const group = /^(and|or)\((.*)\)$/su.exec(rest);
  if (group) {
    return {
      kind: group[1] as "and" | "or",
      negated,
      items: splitTopLevel(group[2]!).map(parseItem),
    };
  }
  const comparison = /^([A-Za-z_][A-Za-z0-9_]*)\.(not\.)?([a-z]+)\.(.*)$/su.exec(rest);
  const operator = comparison?.[3];
  if (!comparison || operator === undefined || !isOperator(operator))
    throw new Error("Unreadable filter expression.");
  const raw = comparison[4]!;
  let value: Comparison["value"];
  if (operator === "in") {
    if (!raw.startsWith("(") || !raw.endsWith(")"))
      throw new Error("An `in` filter needs a (list).");
    const inner = raw.slice(1, -1);
    value = inner === "" ? [] : splitTopLevel(inner).map(unquote);
  } else value = operator === "is" ? normalizeIsValue(raw) : unquote(raw);
  return {
    kind: "comparison",
    column: comparison[1]!,
    operator,
    negated: comparison[2] !== undefined,
    value,
  };
}

/** Parses the text given to `.or(…)`. */
export function parseOrExpression(text: string): FilterGroup {
  return { kind: "or", negated: false, items: splitTopLevel(text).map(parseItem) };
}
