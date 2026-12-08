import { en } from './en';

/*
  Every word the portal shows comes from one catalog, so a Nepali catalog can
  be added beside it once a native speaker has written and reviewed it
  (CLAUDE.md, claims-and-wording.md). Until then every page is in English,
  whatever language the student chose. Nothing is machine-translated.
*/

type Catalog = typeof en;
export type MessageKey = keyof Catalog;

/** The names inside braces in a message: "Step {step} of {of}" gives "step" | "of". */
type Placeholders<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholders<Rest>
  : never;

type ValuesFor<Key extends MessageKey> = [Placeholders<Catalog[Key]>] extends [never]
  ? []
  : [values: Record<Placeholders<Catalog[Key]>, string | number>];

/** A message with no placeholders, for tables of labels picked at run time. */
export type PlainKey = {
  [Key in MessageKey]: [Placeholders<Catalog[Key]>] extends [never] ? Key : never;
}[MessageKey];

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * One message from the catalog, with its placeholders filled. The type
 * checker requires a value for every placeholder the message has.
 *
 * @param key - The message
 * @param values - A value for each `{name}` in it
 * @returns The finished text
 */
export function t<Key extends MessageKey>(key: Key, ...values: ValuesFor<Key>): string {
  const template: string = en[key];
  const filled: Record<string, string | number> | undefined = values[0];
  if (!filled) return template;
  return template.replace(PLACEHOLDER, (match, name: string) =>
    name in filled ? String(filled[name]) : match,
  );
}
