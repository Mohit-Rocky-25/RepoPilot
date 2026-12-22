/**
 * Client-safe & SSR-safe SVG XSS Sanitizer.
 * Uses DOMParser when available and valid XML is provided, with a strict regex
 * defense-in-depth fallback for SSR and malformed SVG snippets.
 */

const FORBIDDEN_ELEMENTS = new Set([
  "script",
  "style",
  "foreignobject",
  "animate",
  "animatetransform",
  "animatemotion",
  "set",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "handler",
  "listener"
]);

const URL_ATTRIBUTES = new Set([
  "href",
  "xlink:href",
  "src",
  "action",
  "formaction",
  "poster",
  "background",
  "from",
  "to",
  "values"
]);

function decodeEntitiesAndStripControls(raw: string): string {
  const decoded = raw
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#([0-9]+);?/g, (_m, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "")
    .replace(/&newline;/gi, "");

  return decoded.replace(/[\u0000-\u0020\u007f-\u009f]+/g, "").toLowerCase();
}

function isDangerousUrl(value: string, isUseTag: boolean): boolean {
  const normalized = decodeEntitiesAndStripControls(value);
  if (!normalized) return false;
  if (normalized.startsWith("#")) return false;

  if (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:") ||
    normalized.startsWith("blob:") ||
    normalized.startsWith("file:")
  ) {
    return true;
  }

  if (
    isUseTag &&
    (normalized.startsWith("http:") ||
      normalized.startsWith("https:") ||
      normalized.startsWith("//"))
  ) {
    return true;
  }

  return false;
}

function sanitizeStyleValue(styleValue: string): string {
  const normalized = decodeEntitiesAndStripControls(styleValue);
  if (
    normalized.includes("javascript:") ||
    normalized.includes("vbscript:") ||
    normalized.includes("data:text/html") ||
    normalized.includes("expression(") ||
    normalized.includes("@import")
  ) {
    return "";
  }
  return styleValue.replace(
    /url\s*\(\s*['"]?\s*(?:javascript:|vbscript:|data:|https?:|\/\/)[^)]*\)/gi,
    "none"
  );
}

function sanitizeSvgWithRegex(rawSvg: string): string {
  let out = rawSvg
    // Strip XML processing instructions (e.g., <?xml-stylesheet ...?>)
    .replace(/<\?[\s\S]*?\?>/gi, "")
    // Strip paired dangerous elements
    .replace(
      /<(script|style|foreignObject|animate|animateTransform|animateMotion|set|iframe|object|embed|handler|listener)\b[\s\S]*?<\/\1\s*>/gi,
      ""
    )
    // Strip self-closing or unclosed dangerous elements
    .replace(
      /<\/?(script|style|foreignObject|animate|animateTransform|animateMotion|set|iframe|object|embed|link|meta|base|handler|listener)\b[^>]*\/?>/gi,
      ""
    )
    // Strip all inline event handlers (onload, onerror, onclick, onmouseover, etc.)
    .replace(/\s+on[a-zA-Z0-9_-]*\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, "")
    // Strip dangerous attributes like srcdoc / formaction
    .replace(/\s+(?:srcdoc|formaction)\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi, "");

  // Neutralize javascript:, vbscript:, data:, blob:, and file: in URL-bearing attributes
  out = out.replace(
    /\b(href|xlink:href|src|action|poster|background)\s*=\s*(['"])([\s\S]*?)\2/gi,
    (fullMatch, attr: string, quote: string, val: string) => {
      if (isDangerousUrl(val, false)) {
        return `${attr}=${quote}#${quote}`;
      }
      return fullMatch;
    }
  );

  // Neutralize unquoted dangerous URL attributes
  out = out.replace(
    /\b(href|xlink:href|src|action|poster|background)\s*=\s*([^\s"'=<>`]+)/gi,
    (fullMatch, attr: string, val: string) => {
      if (isDangerousUrl(val, false)) {
        return `${attr}="#"`;
      }
      return fullMatch;
    }
  );

  // Neutralize external SVG <use> references (allow internal fragments like #icon)
  out = out.replace(
    /<use\b([^>]*?)(?:href|xlink:href)\s*=\s*(['"])([\s\S]*?)\2([^>]*)>/gi,
    (fullMatch, before: string, quote: string, val: string, after: string) => {
      if (isDangerousUrl(val, true)) {
        return `<use${before}href=${quote}#${quote}${after}>`;
      }
      return fullMatch;
    }
  );

  // Sanitize inline style attributes
  out = out.replace(
    /\bstyle\s*=\s*(['"])([\s\S]*?)\1/gi,
    (_fullMatch, quote: string, val: string) => {
      const safe = sanitizeStyleValue(val);
      return safe ? `style=${quote}${safe}${quote}` : "";
    }
  );

  return out;
}

function sanitizeSvgWithDom(rawSvg: string): string | null {
  if (typeof window === "undefined" || typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") {
    return null;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, "image/svg+xml");

    // Malformed XML (e.g., unescaped angle brackets in attributes) -> fall back to strict regex sanitizer
    if (doc.getElementsByTagName("parsererror").length > 0 || !doc.documentElement) {
      return null;
    }

    if (doc.documentElement.localName.toLowerCase() !== "svg") {
      return null;
    }

    // Remove processing instructions (e.g., xml-stylesheet)
    const childNodes = Array.from(doc.childNodes);
    for (const node of childNodes) {
      if (node.nodeType === 7 /* PROCESSING_INSTRUCTION_NODE */) {
        doc.removeChild(node);
      }
    }

    const toRemove: Element[] = [];
    const allElements = Array.from(doc.getElementsByTagName("*"));
    for (const el of allElements) {
      const tag = el.localName.toLowerCase();
      if (FORBIDDEN_ELEMENTS.has(tag)) {
        toRemove.push(el);
        continue;
      }

      const isUseTag = tag === "use";
      const attrs = Array.from(el.attributes);
      for (const attr of attrs) {
        const attrName = attr.name.toLowerCase();
        const attrValue = attr.value;

        // Strip all inline event handlers and dangerous execution attributes
        if (attrName.startsWith("on") || attrName === "srcdoc" || attrName === "formaction") {
          el.removeAttribute(attr.name);
          continue;
        }

        if (attrName === "style") {
          const safeStyle = sanitizeStyleValue(attrValue);
          if (safeStyle) {
            el.setAttribute(attr.name, safeStyle);
          } else {
            el.removeAttribute(attr.name);
          }
          continue;
        }

        if (URL_ATTRIBUTES.has(attrName)) {
          if (isDangerousUrl(attrValue, isUseTag)) {
            if (isUseTag && attrName === "xlink:href") {
              el.removeAttribute(attr.name);
              el.setAttribute("href", "#");
            } else if (attrName === "href" || attrName === "xlink:href" || attrName === "src") {
              el.setAttribute(attr.name, "#");
            } else {
              el.removeAttribute(attr.name);
            }
          }
        }
      }
    }

    for (const el of toRemove) {
      el.parentNode?.removeChild(el);
    }

    // Re-pass serialized output through regex guard as defense in depth
    const serialized = new XMLSerializer().serializeToString(doc.documentElement);
    return sanitizeSvgWithRegex(serialized);
  } catch {
    return null;
  }
}

/**
 * Sanitizes untrusted SVG markup against script, style, animation, foreignObject,
 * event-handler, and dangerous URI/external <use> XSS vectors.
 */
export function sanitizeSvg(rawSvg: string): string {
  if (!rawSvg) return "";
  const domSanitized = sanitizeSvgWithDom(rawSvg);
  if (domSanitized !== null) {
    return domSanitized;
  }
  return sanitizeSvgWithRegex(rawSvg);
}
