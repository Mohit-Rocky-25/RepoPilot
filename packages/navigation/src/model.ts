/** The part of an expression needed to work out what it refers to. */
export type Expr =
  | { t: "id"; name: string }
  | { t: "member"; object: Expr | undefined; name: string }
  | { t: "call"; fn: Expr }
  /** `object` is set for `this` in `app.use = function () { this… }`. */
  | { t: "this"; object?: string }
  | { t: "super" }
  /** An instance of the class that this expression names. */
  | { t: "instance"; of: Expr }
  /** What the call returns at this position, for `a, b := f()`. */
  | { t: "result"; of: Expr; index: number }
  | { t: "require"; spec: string };

export interface Binding {
  name: string;
  /** 1-based, as editors show them. */
  line: number;
  column: number;
  index: number;
  endLine: number;
  /** Where the value is in place: after `x = x + 1`, not inside it. */
  since: number;
  kind: "import" | "function" | "class" | "variable" | "param" | "member";
  /** Scope it was declared in, where its own type and value are looked up. */
  scope: number;
  ownerClass: number;
  /** For imports: which name of which module; "*" is the module itself. */
  from?: { spec: string; imported: string };
  /** The class (or type) of the value, from an annotation. */
  type?: Expr;
  /** The value it was first given. */
  init?: Expr;
  /** `{ total }`: the key and the variable it repeats are one thing. */
  same?: boolean;
  /** For functions: the declared types of what it returns. */
  returns?: Expr[];
  /** For classes: position in FileModel.classes. */
  classId?: number;
}

export interface Scope {
  parent: number;
  kind: "module" | "function" | "class" | "block";
  names: Map<string, Binding[]>;
}

export interface ClassModel {
  name: string;
  /** Scope in which the bases are named. */
  scope: number;
  bases: Expr[];
  members: Map<string, Binding[]>;
}

export interface Occurrence {
  name: string;
  line: number;
  column: number;
  index: number;
  scope: number;
  classId: number;
  /** "key" marks object keys and keyword arguments, which name nothing we can follow. */
  role: "plain" | "member" | "key";
  object?: Expr;
  /** For names inside `import { a } from "x"`. */
  from?: { spec: string; imported: string };
  /** The new name in `import { a as b }`, which is not a use of `a` by itself. */
  alias?: boolean;
}

export interface FileModel {
  path: string;
  language: "js" | "python" | "go";
  scopes: Scope[];
  classes: ClassModel[];
  occurrences: Occurrence[];
  /** Exported name → a local name, or a name of another module. */
  exports: Map<string, { local?: string; from?: { spec: string; imported: string } }>;
  starExports: string[];
  /** `module.exports = value` */
  commonJs?: Expr;
  /** Members added from outside: `app.use = function () {}` */
  objects: Map<string, Map<string, Binding[]>>;
  goPackage?: string;
}

export interface Node {
  type: string;
  text: string;
  startIndex: number;
  endIndex: number;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
  parent: Node | null;
  children: Node[];
  namedChildren: Node[];
  childForFieldName(name: string): Node | null;
}

/** Shared bookkeeping for the language readers. */
export class ModelBuilder {
  readonly model: FileModel;
  /** Per scope: functions take `var` and Python names, blocks take the rest. */
  scope = 0;
  classId = -1;

  constructor(path: string, language: FileModel["language"]) {
    this.model = {
      path,
      language,
      scopes: [{ parent: -1, kind: "module", names: new Map() }],
      classes: [],
      occurrences: [],
      exports: new Map(),
      starExports: [],
      objects: new Map()
    };
  }

  within<T>(kind: Scope["kind"], run: () => T): T {
    const before = this.scope;
    this.scope = this.model.scopes.push({ parent: before, kind, names: new Map() }) - 1;
    try {
      return run();
    } finally {
      this.scope = before;
    }
  }

  inClass<T>(id: number, run: () => T): T {
    const before = this.classId;
    this.classId = id;
    try {
      return run();
    } finally {
      this.classId = before;
    }
  }

  functionScope(): number {
    let s = this.scope;
    while (this.model.scopes[s].kind === "block") s = this.model.scopes[s].parent;
    return s;
  }

  binding(node: Node, kind: Binding["kind"], extra: Partial<Binding> = {}, whole: Node = node): Binding {
    return {
      name: node.text,
      line: node.startPosition.row + 1,
      column: node.startPosition.column + 1,
      index: node.startIndex,
      endLine: whole.endPosition.row + 1,
      since: node.startIndex,
      kind,
      scope: this.scope,
      ownerClass: this.classId,
      ...extra
    };
  }

  bind(binding: Binding, scope = this.scope): Binding {
    binding.scope = scope;
    const names = this.model.scopes[scope].names;
    const list = names.get(binding.name);
    if (list) list.push(binding);
    else names.set(binding.name, [binding]);
    return binding;
  }

  member(classId: number, binding: Binding) {
    const members = this.model.classes[classId]?.members;
    if (!members) return;
    const list = members.get(binding.name);
    if (list) list.push(binding);
    else members.set(binding.name, [binding]);
  }

  objectMember(object: string, binding: Binding) {
    const members = this.model.objects.get(object) ?? new Map<string, Binding[]>();
    members.set(binding.name, [...(members.get(binding.name) ?? []), binding]);
    this.model.objects.set(object, members);
  }

  openClass(name: string, bases: Expr[] = []): number {
    return this.model.classes.push({ name, scope: this.scope, bases, members: new Map() }) - 1;
  }

  see(node: Node, role: Occurrence["role"], extra: Partial<Occurrence> = {}) {
    this.model.occurrences.push({
      name: node.text,
      line: node.startPosition.row + 1,
      column: node.startPosition.column + 1,
      index: node.startIndex,
      scope: this.scope,
      classId: this.classId,
      role,
      ...extra
    });
  }
}

export const stripQuotes = (text: string) => text.replace(/^['"`]|['"`]$/g, "");
