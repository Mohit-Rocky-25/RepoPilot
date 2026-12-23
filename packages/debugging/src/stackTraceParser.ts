export interface StackFrame {
  raw: string;
  filePath: string;
  lineNumber: number;
  columnNumber?: number;
  functionName?: string;
  isUserCode: boolean;
  isDependency: boolean;
  candidateFiles: string[];
}

export interface ParsedTrace {
  errorType?: string;
  errorMessage?: string;
  frames: StackFrame[];
  chainedExceptions?: { type: string; message: string }[];
}

const ANSI_REGEX = /\x1B\[[0-9;]*[a-zA-Z]/g;
const MAX_TRACE_SIZE = 65536; // 64 KB

export interface ParseTraceOptions {
  /** Go module path (e.g., "github.com/myorg/myrepo") so repo frames aren't flagged as vendor code. */
  goModulePath?: string;
}

function sharedTrailingSegments(a: string, b: string): number {
  const left = a.split("/").reverse();
  const right = b.split("/").reverse();
  let n = 0;
  while (n < left.length && n < right.length && left[n] === right[n]) n++;
  return n;
}

export class StackTraceParser {
  /**
   * Safely parses stack traces for Node/V8, Python (with chained exceptions), Go panics, and Rust panics.
   * Strips ANSI colors, caps size at 64 KB, normalizes Windows paths, and maps candidate repo files.
   */
  static parse(
    rawTrace: string,
    repoFilePaths: string[] = [],
    options?: ParseTraceOptions
  ): ParsedTrace {
    if (!rawTrace || typeof rawTrace !== "string") {
      return { frames: [] };
    }

    // 1. Cap size to 64 KB and strip ANSI escape sequences
    const traceText = rawTrace.slice(0, MAX_TRACE_SIZE).replace(ANSI_REGEX, "");
    const lines = traceText.split("\n");

    const frames: StackFrame[] = [];
    let errorType: string | undefined;
    let errorMessage: string | undefined;
    const chainedExceptions: { type: string; message: string }[] = [];

    // Pre-normalize repo paths to lowercase forward slashes
    const normalizedRepoFiles = repoFilePaths.map((p) => {
      const normalized = p.replace(/\\/g, "/").toLowerCase();
      const segments = normalized.split("/");
      return {
        original: p,
        normalized,
        basename: segments[segments.length - 1]
      };
    });
    const goModuleLower = options?.goModulePath
      ? options.goModulePath.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
      : undefined;

    // Regex patterns
    // 1. Node.js / V8
    // Supports: at Object.<anonymous> (src/app/api/auth.ts:42:15), at async fn (file:line:col),
    // at fn (file:line), and anonymous at file:line(:col).
    const nodePattern =
      /^\s*at\s+(?:async\s+)?(?:new\s+)?(?:([a-zA-Z0-9_$.<>[\]]+)\s+\((node:[a-zA-Z0-9_\-./\\]+|[a-zA-Z]:[\\/][^:]+|\/[^:]+|[a-zA-Z0-9_\-./\\]+):(\d+)(?::(\d+))?\)|(node:[a-zA-Z0-9_\-./\\]+|[a-zA-Z]:[\\/][^:]+|\/[^:]+|[a-zA-Z0-9_\-./\\]+):(\d+)(?::(\d+))?)$/;

    // 2. Python: File "src/pipeline.py", line 42, in process_data
    const pyPattern = /^\s*File\s+"([^"]+)",\s+line\s+(\d+)(?:,\s+in\s+([a-zA-Z0-9_<>\s]+))?$/;

    // 3. Go: /path/to/main.go:85 +0x1a or main.go:85
    const goPattern = /^\s*([a-zA-Z0-9_\-./\\]+\.go):(\d+)(?:\s+\+0x[0-9a-fA-F]+)?$/;

    // 4. Rust: at src/main.rs:24:5 or panicked at '...', src/main.rs:24:5
    const rustPattern = /(?:at\s+|panicked at[^,\n]*,?\s*)([a-zA-Z0-9_\-./\\]+\.rs):(\d+)(?::(\d+))?/;

    // 5. Java / Kotlin: at com.example.MyService.process(MyService.java:45) or at java.base/java.lang.Thread.run(Thread.java:833)
    const jvmPattern = /^\s*at\s+(?:[a-zA-Z0-9_.]+\/)?([a-zA-Z0-9_$.]+)\(([a-zA-Z0-9_\-./\\]+\.(?:java|kt)):(\d+)\)$/;

    // 6. C# / .NET: at MyNamespace.MyClass.MyMethod() in C:\repo\src\MyClass.cs:line 24
    const dotnetPattern = /^\s*at\s+([a-zA-Z0-9_$.<>]+\(?\)?)\s+in\s+([a-zA-Z]:[\\/][^:]+|\/[^:]+|[a-zA-Z0-9_\-./\\]+\.cs):line\s+(\d+)$/;

    // Helper to map and classify file paths
    const classifyPath = (
      rawFilePath: string
    ): { filePath: string; isUserCode: boolean; isDependency: boolean; candidateFiles: string[] } => {
      const normalized = rawFilePath.replace(/\\/g, "/");
      const lower = normalized.toLowerCase();

      // Match against repo files ordered by specificity:
      // 1) exact path  2) longest suffix match  3) basename match
      const exactMatches: string[] = [];
      const suffixMatches: Array<{ path: string; rank: number }> = [];
      const basenameMatches: Array<{ path: string; shared: number }> = [];

      for (const rf of normalizedRepoFiles) {
        if (rf.normalized === lower) {
          exactMatches.push(rf.original);
        } else if (
          lower.endsWith("/" + rf.normalized) ||
          rf.normalized.endsWith("/" + lower)
        ) {
          suffixMatches.push({ path: rf.original, rank: rf.normalized.length });
        } else if (lower.endsWith("/" + rf.basename) || lower === rf.basename) {
          basenameMatches.push({ path: rf.original, shared: sharedTrailingSegments(lower, rf.normalized) });
        }
      }

      suffixMatches.sort((a, b) => b.rank - a.rank);
      // "site-packages/flask/sansio/app.py" shares three trailing segments with
      // "src/flask/sansio/app.py" but only one with "src/flask/app.py".
      basenameMatches.sort((a, b) => b.shared - a.shared);

      const seen = new Set<string>();
      const matching: string[] = [];
      for (const p of [
        ...exactMatches,
        ...suffixMatches.map((s) => s.path),
        ...basenameMatches.map((b) => b.path)
      ]) {
        if (!seen.has(p)) {
          seen.add(p);
          matching.push(p);
        }
      }

      const hardDependency =
        lower.includes("node_modules/") ||
        lower.includes("site-packages/") ||
        lower.includes("/usr/lib/") ||
        lower.includes("/usr/local/go/") ||
        lower.includes("/go/src/") ||
        lower.includes("go/pkg/") ||
        lower.includes("/rustc/") ||
        lower.includes("go/pkg/mod/") ||
        lower.includes(".cargo/registry/") ||
        lower.includes("<anonymous>") ||
        lower.startsWith("node:") ||
        lower.startsWith("internal/") ||
        lower.startsWith("java.") ||
        lower.startsWith("javax.") ||
        lower.startsWith("sun.") ||
        lower.startsWith("jdk.") ||
        lower.startsWith("system.") ||
        lower.startsWith("microsoft.");

      // Check Go module path before treating github.com/ as vendor code.
      const isGithubModulePath = lower.includes("github.com/");
      const isOwnGoModule = Boolean(
        isGithubModulePath &&
          ((goModuleLower && lower.includes(goModuleLower)) ||
            (!goModuleLower && (exactMatches.length > 0 || suffixMatches.length > 0)))
      );
      const isDependency = hardDependency || (isGithubModulePath && !isOwnGoModule);

      const isUserCode = !isDependency && matching.length > 0;
      const resolvedPath = matching[0] || normalized;

      return {
        filePath: resolvedPath,
        isUserCode,
        isDependency,
        candidateFiles: matching
      };
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const line = rawLine.trim();
      if (!line) continue;

      // Detect Python chained exceptions
      if (line.includes("During handling of the above exception, another exception occurred:") ||
          line.includes("The above exception was the direct cause of the following exception:")) {
        if (errorType) {
          chainedExceptions.push({ type: errorType, message: errorMessage || "" });
          errorType = undefined;
          errorMessage = undefined;
        }
        continue;
      }

      // Detect Rust panics
      if (!errorType && line.startsWith("thread '") && line.includes("panicked at")) {
        const panicIdx = line.indexOf("panicked at");
        const afterPanic = line.slice(panicIdx + "panicked at".length).trim();
        const commaIdx = afterPanic.lastIndexOf(",");
        if (commaIdx !== -1) {
          const msgPart = afterPanic.slice(0, commaIdx).trim();
          errorType = line.slice(0, panicIdx + "panicked at".length + 1 + msgPart.length).trim();
          errorMessage = msgPart.replace(/^['"]|['"]$/g, "");
          const locPart = afterPanic.slice(commaIdx + 1).trim();
          const locMatch = locPart.match(/([^:]+):(\d+)(?::(\d+))?/);
          if (locMatch) {
            const { filePath, isUserCode, isDependency, candidateFiles } = classifyPath(locMatch[1].trim());
            frames.push({
              filePath,
              lineNumber: parseInt(locMatch[2], 10),
              columnNumber: locMatch[3] ? parseInt(locMatch[3], 10) : undefined,
              functionName: "panicked",
              isUserCode,
              isDependency,
              candidateFiles,
              raw: line
            });
          }
        } else {
          errorType = line.trim();
          errorMessage = afterPanic;
        }
        continue;
      }

      // Detect error header
      if (!errorType && (line.includes(":") || line.startsWith("panic:"))) {
        if (line.startsWith("panic:")) {
          errorType = "Panic";
          errorMessage = line.slice(6).trim();
          continue;
        }
        const colonIdx = line.indexOf(":");
        if (colonIdx > 0) {
          const prefix = line.slice(0, colonIdx).trim();
          if (
            prefix.endsWith("Error") ||
            prefix.endsWith("Exception") ||
            prefix === "AssertionError" ||
            prefix.includes("Exception in thread")
          ) {
            errorType = prefix.replace(/^Exception in thread "[^"]*"\s+/, "");
            errorMessage = line.slice(colonIdx + 1).trim();
            continue;
          }
        }
      }

      // 1. Check Node.js
      let match = nodePattern.exec(line);
      if (match) {
        const fnName = match[1] || undefined;
        const rawFilePath = match[2] || match[5];
        const lineNum = parseInt(match[3] || match[6], 10);
        const colStr = match[4] || match[7];
        const colNum = colStr ? parseInt(colStr, 10) : undefined;
        const info = classifyPath(rawFilePath);

        frames.push({
          raw: line,
          filePath: info.filePath,
          lineNumber: lineNum,
          columnNumber: colNum,
          functionName: fnName,
          isUserCode: info.isUserCode,
          isDependency: info.isDependency,
          candidateFiles: info.candidateFiles
        });
        continue;
      }

      // 2. Check Python
      match = pyPattern.exec(line);
      if (match) {
        const rawFilePath = match[1];
        const lineNum = parseInt(match[2], 10);
        const fnName = match[3] || undefined;
        const info = classifyPath(rawFilePath);

        frames.push({
          raw: line,
          filePath: info.filePath,
          lineNumber: lineNum,
          functionName: fnName,
          isUserCode: info.isUserCode,
          isDependency: info.isDependency,
          candidateFiles: info.candidateFiles
        });
        continue;
      }

      // 3. Check Go
      match = goPattern.exec(line);
      if (match) {
        const rawFilePath = match[1];
        const lineNum = parseInt(match[2], 10);
        const info = classifyPath(rawFilePath);

        frames.push({
          raw: line,
          filePath: info.filePath,
          lineNumber: lineNum,
          isUserCode: info.isUserCode,
          isDependency: info.isDependency,
          candidateFiles: info.candidateFiles
        });
        continue;
      }

      // 4. Check Rust
      match = rustPattern.exec(line);
      if (match) {
        const rawFilePath = match[1];
        const lineNum = parseInt(match[2], 10);
        const colNum = match[3] ? parseInt(match[3], 10) : undefined;
        const info = classifyPath(rawFilePath);

        frames.push({
          raw: line,
          filePath: info.filePath,
          lineNumber: lineNum,
          columnNumber: colNum,
          isUserCode: info.isUserCode,
          isDependency: info.isDependency,
          candidateFiles: info.candidateFiles
        });
        continue;
      }

      // 5. Check Java / Kotlin
      match = jvmPattern.exec(line);
      if (match) {
        const fnName = match[1];
        const rawFilePath = match[2];
        const lineNum = parseInt(match[3], 10);
        const info = classifyPath(rawFilePath);
        const isJvmDep =
          info.isDependency ||
          /^\s*at\s+(?:java\.base\/|java\.|javax\.|sun\.|jdk\.|org\.springframework\.)/i.test(line);

        frames.push({
          raw: line,
          filePath: info.filePath,
          lineNumber: lineNum,
          functionName: fnName,
          isUserCode: isJvmDep ? false : info.isUserCode,
          isDependency: isJvmDep,
          candidateFiles: info.candidateFiles
        });
        continue;
      }

      // 6. Check C# / .NET
      match = dotnetPattern.exec(line);
      if (match) {
        const fnName = match[1];
        const rawFilePath = match[2];
        const lineNum = parseInt(match[3], 10);
        const info = classifyPath(rawFilePath);

        frames.push({
          raw: line,
          filePath: info.filePath,
          lineNumber: lineNum,
          functionName: fnName,
          isUserCode: info.isUserCode,
          isDependency: info.isDependency,
          candidateFiles: info.candidateFiles
        });
        continue;
      }
    }

    return {
      errorType,
      errorMessage,
      frames,
      chainedExceptions: chainedExceptions.length > 0 ? chainedExceptions : undefined
    };
  }
}
