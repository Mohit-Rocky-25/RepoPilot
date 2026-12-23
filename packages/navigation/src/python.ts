import { ModelBuilder, stripQuotes, type Binding, type Expr, type FileModel, type Node } from "./model";

export function readPython(path: string, root: Node): FileModel {
  const b = new ModelBuilder(path, "python");
  const { model } = b;
  /** Names declared `global` in the function being read. */
  let globals = new Set<string>();
  /** The first parameter of the method being read. */
  let self: string | undefined;

  function typeExpr(node: Node | null): Expr | undefined {
    if (!node) return undefined;
    if (node.type === "type") return typeExpr(node.namedChildren[0] ?? null);
    if (node.type === "string") {
      const name = stripQuotes(node.text);
      return /^\w+$/.test(name) ? { t: "id", name } : undefined;
    }
    if (node.type === "identifier" || node.type === "attribute") return expr(node);
    if (node.type === "generic_type" || node.type === "subscript") {
      const [name, args] = node.namedChildren;
      if (name && /^(t\.|typing\.)?(Optional|Type|type)$/.test(name.text)) {
        return typeExpr(args?.type === "type_parameter" ? args.namedChildren[0] ?? null : args ?? null);
      }
      return name ? typeExpr(name) : undefined;
    }
    if (node.type === "binary_operator" || node.type === "union_type") {
      const parts = node.namedChildren.filter((n) => n.text !== "None");
      return parts.length === 1 ? typeExpr(parts[0]) : undefined;
    }
    return undefined;
  }

  function expr(node: Node | null): Expr | undefined {
    if (!node) return undefined;
    switch (node.type) {
      case "identifier":
        return self && node.text === self ? { t: "this" } : { t: "id", name: node.text };
      case "attribute": {
        const name = node.childForFieldName("attribute");
        return name ? { t: "member", object: expr(node.childForFieldName("object")), name: name.text } : undefined;
      }
      case "call": {
        const fn = node.childForFieldName("function");
        if (fn?.text === "super") return { t: "super" };
        const inner = expr(fn);
        return inner && { t: "call", fn: inner };
      }
      case "parenthesized_expression":
      case "await":
        return expr(node.namedChildren[0] ?? null);
      default:
        return undefined;
    }
  }

  const scopeFor = (name: string) => (globals.has(name) ? 0 : b.scope);

  /** Declares the names on the left of `=`, `for … in`, `with … as` and so on. */
  function target(node: Node, extra: Partial<Binding> = {}) {
    switch (node.type) {
      case "identifier": {
        const scope = model.scopes[b.scope];
        const binding = b.binding(node, b.classId >= 0 && scope.kind === "class" ? "member" : "variable", extra, node.parent ?? node);
        b.bind(binding, scopeFor(node.text));
        if (scope.kind === "class") b.member(b.classId, binding);
        return;
      }
      case "attribute": {
        const object = node.childForFieldName("object");
        const name = node.childForFieldName("attribute");
        if (!object || !name) return;
        const binding = b.binding(name, "member", extra, node.parent ?? node);
        if (self && object.text === self) b.member(b.classId, binding);
        else if (object.type === "identifier") b.objectMember(object.text, binding);
        return;
      }
      case "pattern_list":
      case "tuple_pattern":
      case "list_pattern":
      case "tuple":
      case "list":
      case "list_splat_pattern":
      case "as_pattern_target":
        node.namedChildren.forEach((n) => target(n, extra.since === undefined ? {} : { since: extra.since }));
    }
  }

  function parameter(node: Node) {
    switch (node.type) {
      case "identifier":
        b.bind(b.binding(node, "param"));
        return;
      case "typed_parameter": {
        const inner = node.namedChildren[0];
        const type = inner?.type === "identifier" ? { type: typeExpr(node.childForFieldName("type")) } : {};
        const name = inner?.type === "identifier" ? inner : inner?.namedChildren[0];
        if (name) b.bind(b.binding(name, "param", type, node));
        return;
      }
      case "default_parameter":
      case "typed_default_parameter": {
        const name = node.childForFieldName("name");
        if (name) b.bind(b.binding(name, "param", { type: typeExpr(node.childForFieldName("type")) }, node));
        return;
      }
      case "list_splat_pattern":
      case "dictionary_splat_pattern":
        if (node.namedChildren[0]) b.bind(b.binding(node.namedChildren[0], "param", {}, node));
    }
  }

  function functionLike(node: Node, name: Node | null, isMethod: boolean, isStatic: boolean) {
    const parameters = node.childForFieldName("parameters");
    // Defaults and annotations are read in the scope around the function
    const outerParts: Node[] = [];
    for (const p of parameters?.namedChildren ?? []) {
      for (const part of [p.childForFieldName("value"), p.childForFieldName("type")]) if (part) outerParts.push(part);
    }
    const returns = node.childForFieldName("return_type");
    if (returns) outerParts.push(returns);
    outerParts.forEach((n) => walk(n));
    const skip = new Set([...outerParts.map((n) => n.startIndex)]);

    b.within("function", () => {
      const [outerGlobals, outerSelf] = [globals, self];
      globals = new Set();
      const first = parameters?.namedChildren[0];
      if (isMethod) self = !isStatic && first ? (first.type === "identifier" ? first.text : first.namedChildren[0]?.text) : undefined;
      else if (first && node.type !== "lambda") {
        // A nested function that reuses the name hides it
        if (parameters!.namedChildren.some((p) => p.text === self)) self = undefined;
      }
      for (const p of parameters?.namedChildren ?? []) {
        parameter(p);
        for (const child of p.type === "identifier" ? [p] : p.children) if (!skip.has(child.startIndex)) walk(child);
      }
      const body = node.childForFieldName("body");
      if (body) {
        collectGlobals(body);
        walk(body);
      }
      [globals, self] = [outerGlobals, outerSelf];
    });
  }

  function collectGlobals(node: Node) {
    if (node.type === "global_statement") node.namedChildren.forEach((n) => globals.add(n.text));
    else if (!/^(function_definition|class_definition|lambda)$/.test(node.type)) node.namedChildren.forEach(collectGlobals);
  }

  function imported(node: Node, spec: string) {
    const name = node.type === "aliased_import" ? node.childForFieldName("name") : node;
    const alias = node.type === "aliased_import" ? node.childForFieldName("alias") : null;
    const id = name?.namedChildren[0];
    if (!id) return;
    const from = { spec, imported: id.text };
    b.bind(b.binding(alias ?? id, "import", { from }), scopeFor((alias ?? id).text));
    b.see(id, "plain", alias ? { from } : {});
    if (alias) b.see(alias, "plain", { alias: true });
  }

  function walk(node: Node, decorators: string[] = []) {
    switch (node.type) {
      case "identifier":
        b.see(node, "plain");
        return;
      case "string": {
        node.namedChildren.filter((c) => c.type === "interpolation").forEach((c) => walk(c));
        return;
      }
      case "comment":
        return;
      case "import_from_statement":
      case "future_import_statement": {
        const source = node.childForFieldName("module_name");
        const spec = source?.text.replace(/\s/g, "") ?? "__future__";
        const dotted = source?.type === "relative_import" ? source.namedChildren.find((c) => c.type === "dotted_name") : source;
        const dots = spec.match(/^\.*/)![0];
        dotted?.namedChildren.forEach((part, i, parts) =>
          b.see(part, "plain", { from: { spec: dots + parts.slice(0, i + 1).map((p) => p.text).join("."), imported: "*" } })
        );
        for (const child of node.namedChildren) {
          if (source && child.startIndex === source.startIndex) continue;
          if (child.type === "wildcard_import") model.starExports.push(spec);
          else imported(child, spec);
        }
        return;
      }
      case "import_statement":
        for (const child of node.namedChildren) {
          const alias = child.type === "aliased_import" ? child.childForFieldName("alias") : null;
          const name = child.type === "aliased_import" ? child.childForFieldName("name") : child;
          if (!name) continue;
          const first = name.namedChildren[0];
          if (alias) {
            b.bind(b.binding(alias, "import", { from: { spec: name.text, imported: "*" } }), scopeFor(alias.text));
            b.see(alias, "plain", { alias: true });
          } else if (first) b.bind(b.binding(first, "import", { from: { spec: first.text, imported: "*" } }), scopeFor(first.text));
          name.namedChildren.forEach((part, i) =>
            b.see(part, "plain", {
              from: {
                spec: name.namedChildren.slice(0, i + 1).map((p) => p.text).join("."),
                imported: "*"
              }
            })
          );
        }
        return;

      case "decorated_definition": {
        const list = node.namedChildren.filter((c) => c.type === "decorator");
        list.forEach((d) => walk(d));
        const definition = node.childForFieldName("definition");
        if (definition) walk(definition, list.map((d) => d.text));
        return;
      }
      case "class_definition": {
        const name = node.childForFieldName("name");
        const superclasses = node.childForFieldName("superclasses");
        const bases = (superclasses?.namedChildren ?? []).flatMap((n) => (n.type === "keyword_argument" ? [] : expr(n) ?? []));
        const id = b.openClass(name?.text ?? "", bases);
        if (name) {
          const binding = b.bind(b.binding(name, "class", { classId: id }, node), scopeFor(name.text));
          if (model.scopes[b.scope].kind === "class") b.member(b.classId, binding);
          b.see(name, "plain");
        }
        if (superclasses) walk(superclasses);
        const outerSelf = self;
        self = undefined;
        b.within("class", () => b.inClass(id, () => node.childForFieldName("body")?.children.forEach((c) => walk(c))));
        self = outerSelf;
        return;
      }
      case "function_definition": {
        const name = node.childForFieldName("name");
        const isMethod = model.scopes[b.scope].kind === "class";
        if (name) {
          const returns = typeExpr(node.childForFieldName("return_type"));
          const extra: Partial<Binding> = returns ? { returns: [returns] } : {};
          // A property is read like a field
          if (decorators.some((d) => /property/.test(d))) extra.type = returns;
          const binding = b.bind(b.binding(name, "function", extra, node), scopeFor(name.text));
          if (isMethod) b.member(b.classId, binding);
          b.see(name, "plain");
        }
        functionLike(node, name, isMethod, decorators.some((d) => /staticmethod/.test(d)));
        return;
      }
      case "lambda":
        functionLike(node, null, false, false);
        return;
      case "list_comprehension":
      case "set_comprehension":
      case "dictionary_comprehension":
      case "generator_expression":
        b.within("function", () => {
          const clauses = node.namedChildren.filter((c) => c.type === "for_in_clause");
          for (const clause of clauses) {
            const left = clause.childForFieldName("left");
            if (left) target(left);
          }
          node.children.forEach((c) => walk(c));
        });
        return;

      case "assignment": {
        const left = node.childForFieldName("left");
        const right = node.childForFieldName("right");
        if (left) target(left, { type: typeExpr(node.childForFieldName("type")), init: expr(right), since: node.endIndex });
        node.children.forEach((c) => walk(c));
        return;
      }
      case "for_statement": {
        const left = node.childForFieldName("left");
        if (left) target(left);
        node.children.forEach((c) => walk(c));
        return;
      }
      case "named_expression": {
        const name = node.childForFieldName("name");
        if (name) target(name, { init: expr(node.childForFieldName("value")) });
        node.children.forEach((c) => walk(c));
        return;
      }
      case "as_pattern": {
        const alias = node.childForFieldName("alias");
        const value = node.namedChildren[0];
        // `except Error as e` gives an instance; `with open() as f` gives whatever the call returns
        const of = expr(value ?? null);
        const extra = node.parent?.type === "except_clause" && of ? { type: of } : { init: of };
        if (alias?.namedChildren.length === 1) target(alias.namedChildren[0], extra);
        else if (alias) target(alias);
        node.children.forEach((c) => walk(c));
        return;
      }
      case "attribute": {
        const object = node.childForFieldName("object");
        const name = node.childForFieldName("attribute");
        if (object) walk(object);
        if (name) b.see(name, "member", { object: expr(object) });
        return;
      }
      case "keyword_argument": {
        const name = node.childForFieldName("name");
        const value = node.childForFieldName("value");
        if (name) b.see(name, "key");
        if (value) walk(value);
        return;
      }
      case "global_statement":
      case "nonlocal_statement":
      default:
        node.children.forEach((c) => walk(c));
    }
  }

  root.children.forEach((c) => walk(c));
  return model;
}
