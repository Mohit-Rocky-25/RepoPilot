import { ModelBuilder, stripQuotes, type Binding, type Expr, type FileModel, type Node } from "./model";

const FUNCTIONS = new Set([
  "function_declaration",
  "generator_function_declaration",
  "function_signature",
  "function_expression",
  "function",
  "generator_function",
  "arrow_function",
  "method_definition"
]);
const MEMBER_DEFS = new Set([
  "method_definition",
  "public_field_definition",
  "field_definition",
  "abstract_method_signature",
  "method_signature",
  "property_signature"
]);

export function readJavaScript(path: string, root: Node): FileModel {
  const b = new ModelBuilder(path, "js");
  const { model } = b;
  /** What `this` is inside `app.use = function () {}` and `X.prototype.y = function () {}`. */
  let thisObject: string | undefined;

  /** Where `infer X` is declared: the whole condition it is part of. */
  let condition = 0;

  const isExports = (n: Node) => n.text === "module.exports" || n.text === "exports";

  function typeExpr(node: Node | null): Expr | undefined {
    if (!node) return undefined;
    switch (node.type) {
      case "type_annotation":
      case "parenthesized_type":
      case "readonly_type":
        return typeExpr(node.namedChildren[0] ?? null);
      case "type_identifier":
      case "identifier":
        return { t: "id", name: node.text };
      case "nested_type_identifier": {
        const module = node.childForFieldName("module");
        const name = node.childForFieldName("name");
        return module && name ? { t: "member", object: typeExpr(module), name: name.text } : undefined;
      }
      case "generic_type": {
        const name = node.childForFieldName("name");
        if (name && /^(Promise|Readonly|Partial|Required|NonNullable|Awaited)$/.test(name.text)) {
          return typeExpr(node.childForFieldName("type_arguments")?.namedChildren[0] ?? null);
        }
        return typeExpr(name);
      }
      case "union_type": {
        const parts = node.namedChildren.filter((n) => !/^(null|undefined)$/.test(n.text));
        return parts.length === 1 ? typeExpr(parts[0]) : undefined;
      }
      default:
        return undefined;
    }
  }

  function expr(node: Node | null): Expr | undefined {
    if (!node) return undefined;
    switch (node.type) {
      case "identifier":
        return { t: "id", name: node.text };
      case "this":
        return { t: "this", object: thisObject };
      case "super":
        return { t: "super" };
      case "member_expression": {
        const property = node.childForFieldName("property");
        return property ? { t: "member", object: expr(node.childForFieldName("object")), name: property.text } : undefined;
      }
      case "call_expression": {
        const fn = node.childForFieldName("function");
        const arg = node.childForFieldName("arguments")?.namedChildren[0];
        if (arg?.type === "string" && (fn?.text === "require" || fn?.type === "import")) {
          return { t: "require", spec: stripQuotes(arg.text) };
        }
        const inner = expr(fn);
        return inner && { t: "call", fn: inner };
      }
      case "new_expression": {
        const of = expr(node.childForFieldName("constructor"));
        return of && { t: "instance", of };
      }
      case "as_expression":
      case "satisfies_expression": {
        const of = typeExpr(node.namedChildren[1] ?? null);
        return of ? { t: "instance", of } : expr(node.namedChildren[0] ?? null);
      }
      case "assignment_expression":
        return expr(node.childForFieldName("right"));
      case "parenthesized_expression":
      case "non_null_expression":
      case "await_expression":
        return expr(node.namedChildren[0] ?? null);
      default:
        return undefined;
    }
  }

  /** Declares every name in `a`, `{ a, b: c = 1 }` or `[a, ...b]`. */
  function pattern(node: Node, kind: Binding["kind"], scope: number, extra: Partial<Binding>, whole: Node, from?: string) {
    switch (node.type) {
      case "identifier":
        b.bind(
          from ? b.binding(node, "import", { from: { spec: from, imported: "*cjs" } }, whole) : b.binding(node, kind, extra, whole),
          scope
        );
        return;
      case "shorthand_property_identifier_pattern":
        b.bind(
          from
            ? b.binding(node, "import", { from: { spec: from, imported: node.text } }, whole)
            : b.binding(node, kind, {}, whole),
          scope
        );
        return;
      case "object_pattern":
        for (const child of node.namedChildren) {
          if (from && child.type === "pair_pattern") {
            const key = child.childForFieldName("key");
            const value = child.childForFieldName("value");
            if (key && value?.type === "identifier") {
              b.bind(b.binding(value, "import", { from: { spec: from, imported: key.text } }, whole), scope);
              continue;
            }
          }
          pattern(child, kind, scope, {}, whole, child.type === "shorthand_property_identifier_pattern" ? from : undefined);
        }
        return;
      case "pair_pattern": {
        const value = node.childForFieldName("value");
        if (value) pattern(value, kind, scope, {}, whole);
        return;
      }
      case "assignment_pattern":
      case "object_assignment_pattern": {
        const left = node.childForFieldName("left") ?? node.namedChildren[0];
        if (left) pattern(left, kind, scope, extra, whole);
        return;
      }
      case "array_pattern":
      case "rest_pattern":
        for (const child of node.namedChildren) pattern(child, kind, scope, {}, whole);
    }
  }

  function parameters(node: Node) {
    const single = node.childForFieldName("parameter");
    if (single) pattern(single, "param", b.scope, {}, single);
    for (const p of node.childForFieldName("parameters")?.namedChildren ?? []) {
      const target = p.childForFieldName("pattern") ?? p;
      const type = typeExpr(p.childForFieldName("type"));
      pattern(target, "param", b.scope, type ? { type } : {}, p);
      // constructor(private store: Store) also declares this.store
      if (p.children.some((c) => c.type === "accessibility_modifier" || c.type === "readonly") && target.type === "identifier") {
        b.member(b.classId, b.binding(target, "member", { type }, p));
      }
    }
  }

  function typeParameters(node: Node) {
    const list = node.childForFieldName("type_parameters") ?? node.namedChildren.find((c) => c.type === "type_parameters");
    for (const p of list?.namedChildren ?? []) {
      const name = p.childForFieldName("name");
      if (name) b.bind(b.binding(name, "param", {}, p));
    }
  }

  const returnsOf = (node: Node) => {
    const type = typeExpr(node.childForFieldName("return_type"));
    return type ? { returns: [type] } : {};
  };

  function functionBody(node: Node, ownName = false) {
    b.within("function", () => {
      const name = node.childForFieldName("name");
      if (ownName && name) {
        b.bind(b.binding(name, "function", returnsOf(node), node));
        b.see(name, "plain");
      }
      typeParameters(node);
      parameters(node);
      for (const child of node.children) if (!name || child.startIndex !== name.startIndex) walk(child);
    });
  }

  function classLike(node: Node, declares: boolean) {
    const name = node.childForFieldName("name");
    const bases: Expr[] = [];
    for (const child of node.namedChildren) {
      if (!/heritage|extends/.test(child.type)) continue;
      const clauses = child.type === "class_heritage" ? child.namedChildren : [child];
      for (const clause of clauses) {
        const values = /clause/.test(clause.type) ? clause.namedChildren : [clause];
        for (const v of values) {
          const base = v.type === "type_arguments" ? undefined : expr(v) ?? typeExpr(v);
          if (base) bases.push(base);
        }
      }
    }
    const id = b.openClass(name?.text ?? "", bases);
    if (name) {
      if (declares) b.bind(b.binding(name, "class", { classId: id }, node));
      b.see(name, "plain");
    }
    b.within("class", () => {
      typeParameters(node);
      b.inClass(id, () => {
        const outer = thisObject;
        thisObject = undefined;
        for (const child of node.children) if (!name || child.startIndex !== name.startIndex) walk(child);
        thisObject = outer;
      });
    });
    return id;
  }

  /** `{ open() {}, close: 1 }` given to a name: its keys become members of that name. */
  function objectLiteral(object: string, node: Node) {
    for (const child of node.namedChildren) {
      if (child.type === "shorthand_property_identifier") {
        b.objectMember(object, b.binding(child, "member", { init: { t: "id", name: child.text }, same: true }));
        continue;
      }
      const key = child.type === "pair" ? child.childForFieldName("key") : child.childForFieldName("name");
      if (key && /property_identifier$/.test(key.type)) {
        const value = child.childForFieldName("value");
        b.objectMember(object, b.binding(key, "member", value ? { init: expr(value) } : {}, child));
      }
    }
  }

  /** Nothing names this exported value, so it gets a name that no code can use. */
  function unnamed(name: string, value: Node) {
    b.bind({ ...b.binding(value, "variable", { init: expr(value) }), name }, 0);
    if (value.type === "object") objectLiteral(name, value);
    if (name === "module.exports") model.commonJs = { t: "id", name };
  }

  function exported(node: Node) {
    const source = node.childForFieldName("source");
    const spec = source ? stripQuotes(source.text) : undefined;
    const declaration = node.childForFieldName("declaration");
    const value = node.childForFieldName("value");
    const isDefault = node.children.some((c) => c.type === "default");
    const clause = node.namedChildren.find((c) => c.type === "export_clause");
    const namespace = node.namedChildren.find((c) => c.type === "namespace_export");

    if (clause) {
      for (const s of clause.namedChildren) {
        const name = s.childForFieldName("name");
        const alias = s.childForFieldName("alias");
        if (!name) continue;
        const from = spec ? { spec, imported: name.text } : undefined;
        model.exports.set((alias ?? name).text, from ? { from } : { local: name.text });
        b.see(name, "plain", from ? { from } : {});
        if (alias) b.see(alias, "plain", from ? { from, alias: true } : { alias: true });
      }
      return;
    }
    if (namespace && spec) {
      const name = namespace.namedChildren[0];
      if (name) model.exports.set(name.text, { from: { spec, imported: "*" } });
      return;
    }
    if (spec && node.children.some((c) => c.type === "*")) {
      model.starExports.push(spec);
      return;
    }
    if (declaration) {
      const before = new Map(Array.from(model.scopes[b.scope].names, ([n, l]) => [n, l.length]));
      walk(declaration);
      const name = declaration.childForFieldName("name");
      if (isDefault && name) model.exports.set("default", { local: name.text });
      else if (!isDefault) {
        for (const [n, list] of model.scopes[b.scope].names) {
          if (list.length > (before.get(n) ?? 0)) model.exports.set(n, { local: n });
        }
      }
      return;
    }
    if (value) {
      const name = value.childForFieldName("name");
      const local = value.type === "identifier" ? value.text : name && /function|class/.test(value.type) ? name.text : undefined;
      if (local && value.type !== "identifier") {
        // `export default function f() {}` in the JavaScript grammar is an expression, but f is a module name
        if (FUNCTIONS.has(value.type)) {
          b.bind(b.binding(name!, "function", returnsOf(value), value));
          b.see(name!, "plain");
          functionBody(value);
        } else classLike(value, true);
      } else walk(value);
      if (local) model.exports.set("default", { local });
      else {
        unnamed("export default", value);
        model.exports.set("default", { local: "export default" });
      }
      return;
    }
    for (const child of node.children) walk(child);
  }

  function imports(node: Node) {
    const source = node.childForFieldName("source");
    if (!source) return;
    const spec = stripQuotes(source.text);
    const add = (node: Node, imported: string, alias = false) => {
      b.bind(b.binding(node, "import", { from: { spec, imported } }));
      b.see(node, "plain", { alias });
    };
    for (const clause of node.namedChildren.filter((c) => c.type === "import_clause")) {
      for (const child of clause.namedChildren) {
        if (child.type === "identifier") add(child, "default");
        else if (child.type === "namespace_import") {
          if (child.namedChildren[0]) add(child.namedChildren[0], "*");
        } else if (child.type === "named_imports") {
          for (const s of child.namedChildren) {
            const name = s.childForFieldName("name");
            const alias = s.childForFieldName("alias");
            if (!name) continue;
            if (alias) {
              b.see(name, "plain", { from: { spec, imported: name.text } });
              add(alias, name.text, true);
            } else add(name, name.text);
          }
        }
      }
    }
  }

  function assignment(node: Node) {
    const left = node.childForFieldName("left");
    const right = node.childForFieldName("right");
    if (!left || !right) return;
    const property = left.type === "member_expression" ? left.childForFieldName("property") : null;
    const object = left.type === "member_expression" ? left.childForFieldName("object") : null;
    let owner: string | undefined;

    if (left.text === "module.exports" || (left.text === "exports" && right.type !== "assignment_expression")) {
      let up: Node | null = node.parent;
      let name: string | undefined;
      while (up && /^(assignment_expression|variable_declarator)$/.test(up.type)) {
        const target = up.childForFieldName("left") ?? up.childForFieldName("name");
        if (target?.type === "identifier" && target.text !== "exports") name = target.text;
        up = up.parent;
      }
      let value: Node = right;
      while (value.type === "assignment_expression" && value.childForFieldName("right")) value = value.childForFieldName("right")!;
      const ownName = value.childForFieldName("name");
      if (name) model.commonJs = { t: "id", name };
      else if (ownName && (FUNCTIONS.has(value.type) || value.type === "class")) {
        model.commonJs = { t: "id", name: ownName.text };
        const isClass = value.type === "class";
        walk(left);
        if (isClass) classLike(value, true);
        else {
          b.bind(b.binding(ownName, "function", {}, value), 0);
          functionBody(value, true);
        }
        return;
      } else if (FUNCTIONS.has(value.type) || value.type === "class") {
        unnamed("module.exports", value);
      } else if (value.type === "object") {
        unnamed("module.exports", value);
        for (const child of value.namedChildren) {
          if (child.type === "shorthand_property_identifier") model.exports.set(child.text, { local: child.text });
          else if (child.type === "pair" && child.childForFieldName("value")?.type === "identifier") {
            model.exports.set(child.childForFieldName("key")!.text, { local: child.childForFieldName("value")!.text });
          }
        }
      } else model.commonJs = expr(value);
    } else if (property && object) {
      const value = expr(right);
      const definition = () => b.binding(property, "member", value ? { init: value } : {}, node);
      if (isExports(object)) {
        model.exports.set(property.text, right.type === "identifier" ? { local: right.text } : {});
        b.objectMember("module.exports", definition());
        owner = "module.exports";
      } else if (object.type === "this") {
        if (thisObject) b.objectMember(thisObject, definition());
        else if (b.classId >= 0) b.member(b.classId, definition());
      } else if (object.type === "identifier") {
        b.objectMember(object.text, definition());
        owner = object.text;
      } else if (object.type === "member_expression" && object.childForFieldName("property")?.text === "prototype") {
        owner = object.childForFieldName("object")?.text;
        if (owner) b.objectMember(owner, definition());
      }
    }
    walk(left);
    const outer = thisObject;
    if (owner && FUNCTIONS.has(right.type) && right.type !== "arrow_function") thisObject = owner;
    walk(right);
    thisObject = outer;
  }

  function walk(node: Node) {
    switch (node.type) {
      case "identifier":
      case "type_identifier":
      case "shorthand_property_identifier":
      case "shorthand_property_identifier_pattern":
        b.see(node, "plain");
        return;
      case "property_identifier":
      case "private_property_identifier":
        b.see(node, "key");
        return;
      case "string":
      case "comment":
      case "regex":
      case "statement_identifier":
        return;

      case "import_statement":
        imports(node);
        return;
      case "export_statement":
        exported(node);
        return;

      case "function_declaration":
      case "generator_function_declaration":
      case "function_signature": {
        const name = node.childForFieldName("name");
        if (name) {
          b.bind(b.binding(name, "function", returnsOf(node), node));
          b.see(name, "plain");
        }
        const outer = thisObject;
        thisObject = name?.text;
        functionBody(node);
        thisObject = outer;
        return;
      }
      case "function_expression":
      case "function":
      case "generator_function":
      case "arrow_function":
        functionBody(node, true);
        return;

      case "class_declaration":
      case "abstract_class_declaration":
      case "interface_declaration":
        classLike(node, true);
        return;
      case "class":
        classLike(node, false);
        return;
      case "type_alias_declaration": {
        const name = node.childForFieldName("name");
        const value = node.childForFieldName("value");
        if (!name) return;
        const alias = value?.type === "object_type" ? undefined : typeExpr(value);
        const id = b.openClass(name.text, alias ? [alias] : []);
        b.bind(b.binding(name, "class", { classId: id }, node));
        b.see(name, "plain");
        b.within("class", () => {
          typeParameters(node);
          b.inClass(id, () => {
            for (const child of node.children) if (child.startIndex !== name.startIndex) walk(child);
          });
        });
        return;
      }
      case "enum_declaration": {
        const name = node.childForFieldName("name");
        const id = b.openClass(name?.text ?? "");
        if (name) {
          b.bind(b.binding(name, "class", { classId: id }, node));
          b.see(name, "plain");
        }
        for (const item of node.childForFieldName("body")?.namedChildren ?? []) {
          const key = item.type === "enum_assignment" ? item.childForFieldName("name") : item;
          if (key?.type === "property_identifier") {
            b.member(id, b.binding(key, "member", { type: { t: "id", name: name?.text ?? "" } }, item));
            b.see(key, "key");
          }
          if (item.type === "enum_assignment") for (const child of item.namedChildren.slice(1)) walk(child);
        }
        return;
      }

      case "method_definition":
      case "public_field_definition":
      case "field_definition":
      case "abstract_method_signature":
      case "method_signature":
      case "property_signature": {
        const name = node.childForFieldName("name") ?? node.childForFieldName("property");
        const inObject = node.parent?.type === "object";
        const isFunction = /method/.test(node.type);
        if (name && /property_identifier$/.test(name.type) && !inObject && MEMBER_DEFS.has(node.type)) {
          const extra: Partial<Binding> = isFunction
            ? returnsOf(node)
            : { type: typeExpr(node.childForFieldName("type")), init: expr(node.childForFieldName("value")) };
          // A getter is read like a field
          if (isFunction && node.children.some((c) => c.type === "get")) extra.type = extra.returns?.[0];
          b.member(b.classId, b.binding(name, "member", extra, node));
        }
        if (name) walk(name);
        // The name is seen once above; what is left has its own parameters
        if (isFunction) functionBody(node);
        else for (const child of node.children) if (!name || child.startIndex !== name.startIndex) walk(child);
        return;
      }

      case "lexical_declaration":
      case "variable_declaration":
        for (const d of node.namedChildren) {
          if (d.type !== "variable_declarator") continue;
          const name = d.childForFieldName("name");
          const value = d.childForFieldName("value");
          if (!name) continue;
          const scope = node.type === "variable_declaration" ? b.functionScope() : b.scope;
          const init = expr(value);
          const type = typeExpr(d.childForFieldName("type"));
          if (init?.t === "require") pattern(name, "import", scope, {}, d, init.spec);
          else if (init?.t === "member" && init.object?.t === "require" && name.type === "identifier") {
            b.bind(b.binding(name, "import", { from: { spec: init.object.spec, imported: init.name } }, d), scope);
          }
          else {
            const isFunction = value && FUNCTIONS.has(value.type);
            pattern(name, isFunction ? "function" : "variable", scope, { type, init, ...(isFunction ? returnsOf(value) : {}) }, d);
          }
          if (value?.type === "class" && name.type === "identifier") {
            const list = model.scopes[scope].names.get(name.text)!;
            Object.assign(list[list.length - 1], { kind: "class", classId: model.classes.length });
          }
          if (value?.type === "object" && name.type === "identifier") objectLiteral(name.text, value);
          for (const child of d.children) walk(child);
        }
        return;

      case "assignment_expression":
        assignment(node);
        return;

      case "function_type":
      case "constructor_type":
      case "call_signature":
      case "construct_signature":
        functionBody(node);
        return;
      case "mapped_type_clause": {
        const name = node.childForFieldName("name");
        if (name) b.bind(b.binding(name, "param"));
        node.children.forEach(walk);
        return;
      }
      case "object_type":
        b.within("block", () => node.children.forEach(walk));
        return;
      case "conditional_type":
        b.within("block", () => {
          const outer = condition;
          condition = b.scope;
          node.children.forEach(walk);
          condition = outer;
        });
        return;
      case "infer_type": {
        const name = node.namedChildren[0];
        if (name?.type === "type_identifier") b.bind(b.binding(name, "param"), condition);
        node.children.forEach(walk);
        return;
      }

      case "statement_block":
      case "for_statement":
      case "switch_body":
        b.within("block", () => node.children.forEach(walk));
        return;
      case "for_in_statement":
        b.within("block", () => {
          const left = node.childForFieldName("left");
          if (left && node.children.some((c) => /^(const|let|var)$/.test(c.type))) pattern(left, "variable", b.scope, {}, left);
          node.children.forEach(walk);
        });
        return;
      case "catch_clause":
        b.within("block", () => {
          const parameter = node.childForFieldName("parameter");
          if (parameter) pattern(parameter, "param", b.scope, {}, parameter);
          node.children.forEach(walk);
        });
        return;

      case "member_expression": {
        const object = node.childForFieldName("object");
        const property = node.childForFieldName("property");
        if (object) walk(object);
        if (property) b.see(property, "member", { object: expr(object) });
        return;
      }
      case "nested_type_identifier": {
        const module = node.childForFieldName("module");
        const name = node.childForFieldName("name");
        if (module) walk(module);
        if (name) b.see(name, "member", { object: typeExpr(module) });
        return;
      }
      case "pair_pattern": {
        const key = node.childForFieldName("key");
        const value = node.childForFieldName("value");
        const declarator = node.parent?.parent;
        const init = declarator?.type === "variable_declarator" ? expr(declarator.childForFieldName("value")) : undefined;
        if (key) {
          if (init?.t === "require") b.see(key, "plain", { from: { spec: init.spec, imported: key.text } });
          else walk(key);
        }
        if (value) walk(value);
        return;
      }
      case "jsx_attribute":
        node.children.forEach(walk);
        return;
      default:
        node.children.forEach(walk);
    }
  }

  for (const child of root.children) walk(child);
  return model;
}
