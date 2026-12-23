export type TokenKind = "text" | "comment" | "string" | "keyword" | "constant" | "number" | "type" | "call";

export interface CodeToken {
  text: string;
  kind: TokenKind;
  /** 1-based. */
  column: number;
  /** A name that can be looked up. */
  name: boolean;
}

const HASH = String.raw`#[^\n]*`;
const SLASH = String.raw`\/\/[^\n]*|\/\*.*?\*\/`;
const REST =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:import|export|from|const|let|var|function|return|if|else|switch|case|break|continue|default|for|while|do|try|catch|finally|throw|new|typeof|instanceof|async|await|yield|class|extends|interface|type|enum|implements|public|private|protected|readonly|static|as|is|in|of|def|elif|except|raise|with|lambda|pass|assert|func|package|struct|map|chan|go|defer|select|range|fn|mut|pub|use|mod|trait|impl|match|loop|crate|where|this|super)\b)|(\b(?:true|false|null|undefined|nil|None|True|False)\b)|(\b\d[\w.]*)|(#?[A-Za-z_$][\w$]*)/
    .source;

const pattern = (comments: string) => new RegExp(`(${comments})|${REST}`, "g");
const PATTERNS = { both: pattern(`${SLASH}|${HASH}`), slash: pattern(SLASH), hash: pattern(HASH) };

function patternFor(filePath?: string): RegExp {
  if (/\.(ts|tsx|js|jsx|mjs|cjs|go|rs|java|kts?)$/i.test(filePath ?? "")) return PATTERNS.slash;
  if (/\.(py|rb|sh|ya?ml|toml)$/i.test(filePath ?? "")) return PATTERNS.hash;
  return PATTERNS.both;
}

/** Words that are keywords in some languages or places and plain names in others. */
const SOMETIMES =
  /^(from|type|is|of|as|def|pass|assert|func|package|struct|map|chan|go|defer|select|range|fn|mut|pub|use|mod|trait|impl|match|loop|crate|where|raise|with|lambda|static|default|async|except)$/;

/** Splits one line of code for colouring. Works on the line alone, so a comment that spans lines is not known. */
export function tokenize(line: string, filePath?: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const add = (text: string, kind: TokenKind, index: number, name = false) => {
    if (text) tokens.push({ text, kind, column: index + 1, name });
  };
  let last = 0;
  for (const m of line.matchAll(patternFor(filePath))) {
    const [text, comment, string, keyword, constant, number] = m;
    add(line.slice(last, m.index), "text", last);
    last = m.index + text.length;
    const after = /^\s*\(/.test(line.slice(last));
    const isName = !comment && !string && !constant && !number && (!keyword || line[m.index - 1] === "." || (SOMETIMES.test(text) && after));
    const kind: TokenKind = comment
      ? "comment"
      : string
        ? "string"
        : constant
          ? "constant"
          : number
            ? "number"
            : !isName
              ? "keyword"
              : /^[A-Z]/.test(text)
                ? "type"
                : after
                  ? "call"
                  : "text";
    add(text, kind, m.index, isName);
  }
  add(line.slice(last), "text", last);
  return tokens;
}
