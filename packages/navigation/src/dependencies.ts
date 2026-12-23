import { familyOf, resolverFor, type Definition } from "./resolver";

export interface FileDependency {
  source: string;
  target: string;
  /** What the source takes from the target; empty when it takes the whole file. */
  names: string[];
  /** The source only hands these names on to others. */
  passesOn: boolean;
}

/**
 * Which file uses which, for JavaScript, TypeScript and Python. A name imported from an index
 * file counts for the file that defines it as well as for the index.
 */
export async function fileDependencies(contents: Map<string, string>): Promise<FileDependency[]> {
  const resolver = resolverFor(contents);
  const all: FileDependency[] = [];
  for (const source of contents.keys()) {
    const family = familyOf(source);
    if (family !== "js" && family !== "python") continue;
    const found = new Map<string, FileDependency>();
    for (const { target, name, passesOn } of await resolver.importsOf(source)) {
      if (target === source) continue;
      const entry = found.get(target) ?? { source, target, names: [], passesOn: true };
      if (name && !entry.names.includes(name)) entry.names.push(name);
      entry.passesOn &&= passesOn;
      found.set(target, entry);
    }
    all.push(...found.values());
  }
  return all;
}

/** Functions, classes and methods a file defines, with the lines they cover. */
export function fileDefinitions(contents: Map<string, string>, path: string): Promise<Definition[]> {
  return resolverFor(contents).definitions(path);
}
