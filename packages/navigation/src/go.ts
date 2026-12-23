import { ModelBuilder, stripQuotes, type Binding, type Expr, type FileModel, type Node } from "./model";

export function readGo(path: string, root: Node): FileModel {
  const b = new ModelBuilder(path, "go");
  const { model } = b;
  /** Methods are attached to their type once every type in the file is known. */
  const fields = (node: Node, name: string) => node.children.filter((c) => c.type === name);

  function typeExpr(node: Node | null): Expr | undefined {
    if (!node) return undefined;
    switch (node.type) {
      case "type_identifier":
        return { t: "id", name: node.text };
      case "pointer_type":
      case "parenthesized_type":
        return typeExpr(node.namedChildren[0] ?? null);
      case "generic_type":
        return typeExpr(node.childForFieldName("type"));
      case "qualified_type": {
        const pkg = node.childForFieldName("package");
        const name = node.childForFieldName("name");
        return pkg && name ? { t: "member", object: { t: "id", name: pkg.text }, name: name.text } : undefined;
      }
      default:
        return undefined;
    }
  }

  function expr(node: Node | null): Expr | undefined {
    if (!node) return undefined;
    switch (node.type) {
      case "identifier":
      case "type_identifier":
        return { t: "id", name: node.text };
      case "selector_expression": {
        const name = node.childForFieldName("field");
        return name ? { t: "member", object: expr(node.childForFieldName("operand")), name: name.text } : undefined;
      }
      case "call_expression": {
        const fn = node.childForFieldName("function");
        if (fn?.text === "new") {
          const of = typeExpr(node.childForFieldName("arguments")?.namedChildren[0] ?? null);
          return of && { t: "instance", of };
        }
        const inner = expr(fn);
        return inner && { t: "call", fn: inner };
      }
      case "composite_literal": {
        const of = typeExpr(node.childForFieldName("type"));
        return of && { t: "instance", of };
      }
      case "type_assertion_expression": {
        const of = typeExpr(node.childForFieldName("type"));
        return of && { t: "instance", of };
      }
      case "unary_expression":
        return expr(node.childForFieldName("operand"));
      case "parenthesized_expression":
        return expr(node.namedChildren[0] ?? null);
      default:
        return undefined;
    }
  }

  function returnsOf(node: Node): Partial<Binding> {
    const result = node.childForFieldName("result");
    if (!result) return {};
    if (result.type !== "parameter_list") {
      const type = typeExpr(result);
      return type ? { returns: [type] } : {};
    }
    const returns: Expr[] = [];
    for (const p of result.namedChildren) {
      const type = typeExpr(p.childForFieldName("type"));
      const count = Math.max(1, namesOf(p).length);
      for (let i = 0; i < count; i++) returns.push(type ?? { t: "id", name: "" });
    }
    return { returns };
  }

  const namesOf = (node: Node) => {
    const type = node.childForFieldName("type");
    return node.namedChildren.filter((c) => /^(identifier|field_identifier)$/.test(c.type) && (!type || c.endIndex <= type.startIndex));
  };

  function parameters(list: Node | null) {
    for (const p of list?.namedChildren ?? []) {
      const type = p.type === "variadic_parameter_declaration" ? undefined : typeExpr(p.childForFieldName("type"));
      for (const name of namesOf(p)) if (name.text !== "_") b.bind(b.binding(name, "param", { type }, p));
    }
  }

  function declare(names: Node[], values: Node[], type: Expr | undefined, whole: Node, kind: Binding["kind"] = "variable") {
    names.forEach((name, i) => {
      if (name.type !== "identifier" || name.text === "_") return;
      const value = values.length === names.length ? expr(values[i]) : undefined;
      const shared = values.length === 1 && names.length > 1 ? expr(values[0]) : undefined;
      const init = value ?? (shared ? ({ t: "result", of: shared, index: i } as Expr) : undefined);
      b.bind(b.binding(name, kind, { type, init }, whole));
    });
  }

  function structure(id: number, type: Node | null) {
    if (type?.type === "struct_type") {
      for (const f of type.namedChildren[0]?.namedChildren ?? []) {
        if (f.type !== "field_declaration") continue;
        const fieldType = typeExpr(f.childForFieldName("type"));
        const names = namesOf(f);
        for (const name of names) b.member(id, b.binding(name, "member", { type: fieldType }, f));
        if (names.length === 0 && fieldType) {
          model.classes[id].bases.push(fieldType);
          const node = f.childForFieldName("type")!;
          const last = node.type === "qualified_type" ? node.childForFieldName("name")! : node.type === "generic_type" ? node.namedChildren[0] : node;
          b.member(id, b.binding(last, "member", { type: fieldType }, f));
        }
      }
    } else if (type?.type === "interface_type") {
      for (const m of type.namedChildren) {
        const name = /^method_(spec|elem)$/.test(m.type) ? m.childForFieldName("name") : null;
        if (name) b.member(id, b.binding(name, "member", returnsOf(m), m));
        else if (/constraint_elem|type_elem/.test(m.type) && m.namedChildren.length === 1) {
          const base = typeExpr(m.namedChildren[0]);
          if (base) model.classes[id].bases.push(base);
        }
      }
    } else {
      const base = typeExpr(type);
      if (base) model.classes[id].bases.push(base);
    }
  }

  /** Parameters and results share one scope with the outermost block of the body. */
  const inBody = (node: Node) => (node.type === "block" ? node.children.forEach(walk) : walk(node));

  function walk(node: Node) {
    switch (node.type) {
      case "identifier":
      case "type_identifier":
      case "package_identifier":
        b.see(node, "plain");
        return;
      case "field_identifier":
        b.see(node, "key");
        return;
      case "comment":
      case "interpreted_string_literal":
      case "raw_string_literal":
      case "label_name":
        return;
      case "package_clause":
        model.goPackage = node.namedChildren[0]?.text;
        return;
      case "import_spec": {
        const spec = stripQuotes(node.childForFieldName("path")?.text ?? "");
        const name = node.childForFieldName("name");
        if (name?.type === "dot") model.starExports.push(spec);
        else if (name?.type === "package_identifier") {
          b.bind(b.binding(name, "import", { from: { spec, imported: "*" } }));
          b.see(name, "plain", { alias: true });
        } else {
          const path = node.childForFieldName("path")!;
          // The name comes from the package; its last path part is the convention
          const parts = spec.split("/");
          const last = /^v\d+$/.test(parts[parts.length - 1]) && parts.length > 1 ? parts[parts.length - 2] : parts[parts.length - 1];
          b.bind({ ...b.binding(path, "import", { from: { spec, imported: "*" } }), name: last.replace(/^go-|\.v\d+$|-go$/g, "").replace(/-/g, "") });
        }
        return;
      }

      case "type_spec":
      case "type_alias": {
        const name = node.childForFieldName("name");
        const type = node.childForFieldName("type");
        if (!name) return;
        const id = b.openClass(name.text);
        b.bind(b.binding(name, "class", { classId: id }, node));
        b.see(name, "plain");
        structure(id, type);
        b.within("block", () => {
          parameters(node.childForFieldName("type_parameters"));
          for (const child of node.children) if (child.startIndex !== name.startIndex) walk(child);
        });
        return;
      }
      case "function_declaration":
      case "method_declaration": {
        const name = node.childForFieldName("name");
        const receiver = node.childForFieldName("receiver");
        if (name && node.type === "function_declaration") {
          b.bind(b.binding(name, "function", returnsOf(node), node));
          b.see(name, "plain");
        } else if (name) {
          const type = typeExpr(receiver?.namedChildren[0]?.childForFieldName("type") ?? null);
          if (type?.t === "id") b.objectMember(type.name, b.binding(name, "member", returnsOf(node), node));
          b.see(name, "key");
        }
        b.within("function", () => {
          parameters(node.childForFieldName("type_parameters"));
          parameters(receiver);
          parameters(node.childForFieldName("parameters"));
          const result = node.childForFieldName("result");
          if (result?.type === "parameter_list") parameters(result);
          for (const child of node.children) if (!name || child.startIndex !== name.startIndex) inBody(child);
        });
        return;
      }
      case "func_literal":
        b.within("function", () => {
          parameters(node.childForFieldName("parameters"));
          const result = node.childForFieldName("result");
          if (result?.type === "parameter_list") parameters(result);
          node.children.forEach(inBody);
        });
        return;

      case "block":
      case "if_statement":
      case "for_statement":
      case "expression_switch_statement":
      case "select_statement":
      case "expression_case":
      case "default_case":
      case "communication_case":
        b.within("block", () => node.children.forEach(walk));
        return;
      case "type_switch_statement":
        b.within("block", () => {
          const alias = node.childForFieldName("alias")?.namedChildren[0];
          const cases = node.children.filter((c) => /_case$/.test(c.type));
          for (const child of node.children) if (!cases.includes(child)) walk(child);
          if (alias) b.bind(b.binding(alias, "variable", { init: expr(node.childForFieldName("value")) }));
          for (const c of cases) {
            b.within("block", () => {
              const types = fields(c, "type_identifier").concat(fields(c, "pointer_type"), fields(c, "qualified_type"));
              if (alias && types.length === 1) b.bind(b.binding(alias, "variable", { type: typeExpr(types[0]) }));
              c.children.forEach(walk);
            });
          }
        });
        return;

      case "short_var_declaration": {
        node.children.forEach(walk);
        const left = node.childForFieldName("left")?.namedChildren ?? [];
        const right = node.childForFieldName("right")?.namedChildren ?? [];
        // `a, err := …` only declares the names that are new in this block
        const known = model.scopes[b.scope].names;
        const fresh = left.map((n) => (known.has(n.text) ? null : n));
        left.forEach((_, i) => {
          if (!fresh[i]) return;
          const value = right.length === left.length ? expr(right[i]) : undefined;
          const shared = right.length === 1 && left.length > 1 ? expr(right[0]) : undefined;
          if (fresh[i]!.type !== "identifier" || fresh[i]!.text === "_") return;
          b.bind(
            b.binding(fresh[i]!, "variable", {
              init: value ?? (shared ? { t: "result", of: shared, index: i } : undefined)
            }, node)
          );
        });
        return;
      }
      case "var_spec":
      case "const_spec":
        node.children.forEach(walk);
        declare(
          namesOf(node).length ? namesOf(node) : fields(node, "identifier"),
          node.childForFieldName("value")?.namedChildren ?? [],
          typeExpr(node.childForFieldName("type")),
          node
        );
        return;
      case "range_clause": {
        node.children.forEach(walk);
        if (node.children.some((c) => c.type === ":=")) declare(node.childForFieldName("left")?.namedChildren ?? [], [], undefined, node);
        return;
      }
      case "receive_statement": {
        node.children.forEach(walk);
        if (node.children.some((c) => c.type === ":=")) declare(node.childForFieldName("left")?.namedChildren ?? [], [], undefined, node);
        return;
      }

      case "selector_expression": {
        const operand = node.childForFieldName("operand");
        const name = node.childForFieldName("field");
        if (operand) walk(operand);
        if (name) b.see(name, "member", { object: expr(operand) });
        return;
      }
      case "qualified_type": {
        const pkg = node.childForFieldName("package");
        const name = node.childForFieldName("name");
        if (pkg) walk(pkg);
        if (pkg && name) b.see(name, "member", { object: { t: "id", name: pkg.text } });
        return;
      }
      case "composite_literal": {
        const type = node.childForFieldName("type");
        const of = typeExpr(type);
        if (type) walk(type);
        for (const element of node.childForFieldName("body")?.namedChildren ?? []) {
          const key = element.type === "keyed_element" ? element.namedChildren[0]?.namedChildren[0] : undefined;
          if (key?.type === "identifier" && of) {
            // Could be a struct field or, for a map, an ordinary name; the resolver tries both
            b.see(key, "member", { object: { t: "instance", of } });
            element.namedChildren.slice(1).forEach(walk);
          } else walk(element);
        }
        return;
      }
      default:
        node.children.forEach(walk);
    }
  }

  root.children.forEach(walk);
  return model;
}
