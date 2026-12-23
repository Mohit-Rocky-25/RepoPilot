import { MAX_REPO_FILES, MAX_TEXT_FILE_BYTES, selectWithinCap } from "./fileSelection";
import zlib from "zlib";
import type { RepositoryFile } from "@repopilot/core";

export interface SkippedFilesReport {
  totalSkipped: number;
  tooLarge: number;
  binary: number;
  ignoredDirectory: number;
  overFileCap: number;
  symlinks?: number;
  oversizedFiles?: number;
}

export interface TarballExtractionOptions {
  maxArchiveSizeBytes?: number; // default: 60 MB
  maxTotalExtractedBytes?: number; // default: 50 MB
  maxUnpackedBytes?: number; // default: 160 MB (zip-bomb guard while decompressing)
  maxFileSize?: number; // default: 512 KB (cached text content cap)
  maxSingleFileSize?: number; // default: 10 MB (strict abort cap per file unless skipOversizedFiles=true)
  maxFileCount?: number; // default: 1500 (strict abort cap unless truncateOnFileCap=true)
  maxPathLength?: number; // default: 512 (strict abort cap)
  subfolder?: string; // optional subfolder filter
  skipSymlinksAndHardlinks?: boolean; // when true, skip typeflag '1'/'2' instead of aborting repo
  skipOversizedFiles?: boolean; // when true, skip files > maxSingleFileSize instead of aborting repo
  truncateOnFileCap?: boolean; // when true, stop ingesting at maxFileCount with truncated=true
}

export interface ExtractedRepository {
  files: RepositoryFile[];
  contents: Map<string, string>; // path -> content
  totalFilesExtracted: number;
  totalBytesExtracted: number;
  truncated?: boolean;
  skippedReport?: SkippedFilesReport;
}

const DEFAULT_OPTIONS: Required<Omit<TarballExtractionOptions, "subfolder">> & { subfolder?: string } = {
  maxArchiveSizeBytes: 60 * 1024 * 1024,
  maxTotalExtractedBytes: 50 * 1024 * 1024, // 50 MB of files kept after selection
  maxUnpackedBytes: 160 * 1024 * 1024,
  maxFileSize: MAX_TEXT_FILE_BYTES,
  maxSingleFileSize: 10 * 1024 * 1024, // 10 MB
  maxFileCount: MAX_REPO_FILES,
  maxPathLength: 512,
  subfolder: undefined,
  skipSymlinksAndHardlinks: false,
  skipOversizedFiles: false,
  truncateOnFileCap: false
};

const IGNORED_PREFIXES = [
  "node_modules/",
  ".git/",
  "dist/",
  "build/",
  ".next/",
  "vendor/",
  "target/",
  "venv/",
  ".venv/",
  "__pycache__/"
];

const BINARY_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "svg", "ico",
  "exe", "dll", "so", "dylib", "bin", "o", "a",
  "zip", "tar", "gz", "7z", "rar",
  "pdf", "doc", "docx", "mp3", "mp4", "wav",
  "woff", "woff2", "ttf", "eot", "otf", "wasm"
]);

function detectLanguage(ext?: string, path?: string): string {
  if (!ext) {
    if (path?.endsWith("Dockerfile")) return "Dockerfile";
    if (path?.endsWith("Makefile")) return "Makefile";
    return "Plain Text";
  }
  switch (ext.toLowerCase()) {
    case "ts":
    case "tsx":
      return "TypeScript";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "JavaScript";
    case "py":
      return "Python";
    case "go":
      return "Go";
    case "rs":
      return "Rust";
    case "java":
      return "Java";
    case "kt":
    case "kts":
      return "Kotlin";
    case "c":
    case "h":
      return "C";
    case "cpp":
    case "hpp":
    case "cc":
      return "C++";
    case "cs":
      return "C#";
    case "rb":
      return "Ruby";
    case "php":
      return "PHP";
    case "swift":
      return "Swift";
    case "json":
      return "JSON";
    case "md":
    case "mdx":
      return "Markdown";
    case "html":
      return "HTML";
    case "css":
    case "scss":
      return "CSS";
    case "yml":
    case "yaml":
      return "YAML";
    case "toml":
      return "TOML";
    case "sh":
    case "bash":
      return "Shell";
    case "sql":
      return "SQL";
    default:
      return "Plain Text";
  }
}

function parsePaxPath(data: Buffer): string | null {
  const text = data.toString("utf-8");
  let pos = 0;
  while (pos < text.length) {
    const spaceIdx = text.indexOf(" ", pos);
    if (spaceIdx === -1) break;
    const len = Number.parseInt(text.slice(pos, spaceIdx), 10);
    if (!Number.isFinite(len) || len <= 0) break;
    const recordEnd = pos + len;
    const record = text.slice(spaceIdx + 1, recordEnd).replace(/\n$/, "");
    if (record.startsWith("path=")) {
      return record.slice(5);
    }
    pos = recordEnd;
  }
  return null;
}

/**
 * Safely extracts a gzipped tarball stream/buffer into an in-memory repository structure.
 * Defends against tar-bombs, path traversal (../), absolute paths, null bytes, and malicious symlinks.
 */
export function extractTarballSafely(
  archiveBuffer: Buffer,
  options?: TarballExtractionOptions
): ExtractedRepository {
  const opts = { ...DEFAULT_OPTIONS, ...options };

  if (archiveBuffer.length > opts.maxArchiveSizeBytes) {
    throw new Error(
      `Repository archive exceeds maximum allowed size of ${(opts.maxArchiveSizeBytes / (1024 * 1024)).toFixed(0)} MB.`
    );
  }

  // Decompress gzipped tarball
  let tarBuffer: Buffer;
  try {
    tarBuffer = zlib.gunzipSync(archiveBuffer, {
      maxOutputLength: opts.maxUnpackedBytes
    });
  } catch (err: any) {
    if (err.code === "ERR_BUFFER_TOO_LARGE" || err.message?.includes("maxOutputLength")) {
      throw new Error(`Extracted repository content exceeds maximum total size of ${(opts.maxUnpackedBytes / (1024 * 1024)).toFixed(0)} MB.`);
    }
    throw new Error(`Failed to decompress repository archive: ${err.message}`);
  }

  const entries: { path: string; isBinary: boolean; ext?: string; data: Buffer }[] = [];
  const contents = new Map<string, string>();
  const skippedReport: SkippedFilesReport = {
    totalSkipped: 0,
    tooLarge: 0,
    binary: 0,
    ignoredDirectory: 0,
    overFileCap: 0,
    symlinks: 0,
    oversizedFiles: 0
  };
  let totalBytes = 0;
  let truncated = false;

  const cleanSubfolder = opts.subfolder ? opts.subfolder.trim().replace(/^\/+|\/+$/g, "") : null;

  let offset = 0;
  let nextGnuLongName: string | null = null;
  let nextPaxPath: string | null = null;

  while (offset + 512 <= tarBuffer.length) {
    const headerBlock = tarBuffer.subarray(offset, offset + 512);
    offset += 512;

    // Two consecutive zero blocks indicate the end of the archive
    if (headerBlock.every((b) => b === 0)) {
      break;
    }

    // File size in octal (bytes 124..136)
    const sizeStr = headerBlock.subarray(124, 136).toString("utf-8").replace(/\0.*$/, "").trim();
    const fileSize = parseInt(sizeStr, 8) || 0;

    // Type flag (byte 156)
    const typeFlag = String.fromCharCode(headerBlock[156] || 48); // '0' is 48

    // Read content bytes (padded to 512-byte block)
    const paddedSize = Math.ceil(fileSize / 512) * 512;
    if (offset + paddedSize > tarBuffer.length) {
      break; // Truncated tar archive
    }
    const fileData = tarBuffer.subarray(offset, offset + fileSize);
    offset += paddedSize;

    // Handle POSIX PAX extended headers ('x' per-entry, 'g' global) so they never leak as fake files
    if (typeFlag === "x") {
      const paxPath = parsePaxPath(fileData);
      if (paxPath !== null) {
        nextPaxPath = paxPath;
      }
      continue;
    }
    if (typeFlag === "g" || typeFlag === "K") {
      continue;
    }

    // Handle GNU LongName header (typeflag 'L')
    if (typeFlag === "L") {
      nextGnuLongName = fileData.toString("utf-8").replace(/\0.*$/, "").trim();
      continue;
    }

    // Check for null bytes in raw header name block
    const nameField = headerBlock.subarray(0, 100);
    const firstNull = nameField.indexOf(0);
    if (firstNull !== -1) {
      for (let i = firstNull + 1; i < 100; i++) {
        if (nameField[i] !== 0) {
          throw new Error(`Security Violation: Null byte in archive path detected.`);
        }
      }
    }

    // Read header fields (prefer PAX path, then GNU LongName, then ustar name)
    const overrideName = nextPaxPath || nextGnuLongName;
    nextPaxPath = null;
    nextGnuLongName = null;

    if (overrideName && overrideName.includes("\0")) {
      throw new Error(`Security Violation: Null byte in archive path detected.`);
    }
    let rawName = overrideName || nameField.toString("utf-8").replace(/\0.*$/, "").trim();

    // Check ustar prefix (bytes 345..500) only when no full-path override was supplied
    if (!overrideName) {
      const prefix = headerBlock.subarray(345, 500).toString("utf-8").replace(/\0.*$/, "").trim();
      if (prefix && !rawName.startsWith(prefix)) {
        rawName = `${prefix}/${rawName}`;
      }
    }

    // Entry Type Enforcement:
    // Devices ('3', '4') and FIFOs ('6') are always prohibited.
    // Symlinks ('2') and hardlinks ('1') are skipped gracefully when skipSymlinksAndHardlinks=true
    // (used for real GitHub repos), or rejected in strict mode.
    if (typeFlag === "2" || typeFlag === "1") {
      if (opts.skipSymlinksAndHardlinks) {
        skippedReport.symlinks = (skippedReport.symlinks ?? 0) + 1;
        skippedReport.totalSkipped += 1;
        continue;
      }
      if (typeFlag === "2") {
        throw new Error(`Security Violation: Prohibited tar entry type: Malicious symlink detected ("${rawName}").`);
      }
      throw new Error(`Security Violation: Prohibited tar entry type: Hard link detected ("${rawName}").`);
    }
    if (typeFlag === "3" || typeFlag === "4") {
      throw new Error(`Security Violation: Prohibited tar entry type: Device entry detected ("${rawName}").`);
    }
    if (typeFlag === "6") {
      throw new Error(`Security Violation: Prohibited tar entry type: FIFO/pipe entry detected ("${rawName}").`);
    }

    // Absolute paths, backslashes, drive letters, and traversal checks on rawName
    if (rawName.startsWith("/") || rawName.startsWith("\\")) {
      throw new Error(`Security Violation: Absolute path detected in archive entry ("${rawName}").`);
    }
    if (rawName.includes("\\")) {
      throw new Error(`Security Violation: Backslash in archive path detected ("${rawName}").`);
    }
    if (/^[a-zA-Z]:/.test(rawName)) {
      throw new Error(`Security Violation: Drive letter detected in archive entry ("${rawName}").`);
    }
    if (rawName.includes("..") || rawName.split("/").some((p) => p === "..")) {
      throw new Error(`Security Violation: Path traversal detected in archive entry ("${rawName}").`);
    }

    // Strip top-level directory (GitHub archives wrap files in <owner>-<repo>-<sha>/)
    const parts = rawName.split("/").filter(Boolean);
    if (parts.length <= 1) {
      continue; // Root directory entry itself
    }
    const relativePath = parts.slice(1).join("/");

    // Path length validation
    if (relativePath.length > opts.maxPathLength || rawName.length > opts.maxPathLength) {
      throw new Error(
        `Security Violation: Path length (${Math.max(relativePath.length, rawName.length)}) exceeds maximum allowed length of ${opts.maxPathLength} characters.`
      );
    }

    // Secondary path validation on relative path
    if (
      relativePath.includes("\0") ||
      relativePath.includes("..") ||
      relativePath.startsWith("/") ||
      relativePath.includes("\\") ||
      /^[a-zA-Z]:/.test(relativePath)
    ) {
      throw new Error(`Security Violation: Path traversal detected in archive entry ("${relativePath}").`);
    }

    // Skip directories (typeflag '5' or trailing slash)
    if (typeFlag === "5" || rawName.endsWith("/")) {
      continue;
    }

    // Single file size limit enforcement
    if (fileSize > opts.maxSingleFileSize) {
      if (opts.skipOversizedFiles) {
        skippedReport.tooLarge += 1;
        skippedReport.oversizedFiles = (skippedReport.oversizedFiles ?? 0) + 1;
        skippedReport.totalSkipped += 1;
        continue;
      }
      throw new Error(
        `Security Violation: File "${relativePath}" exceeds maximum single file size limit of ${opts.maxSingleFileSize} bytes.`
      );
    }

    // Subfolder filtering if requested
    if (cleanSubfolder && !relativePath.startsWith(cleanSubfolder + "/") && relativePath !== cleanSubfolder) {
      continue;
    }

    // Skip ignored directories and track in skipped report
    if (IGNORED_PREFIXES.some((p) => relativePath.startsWith(p) || relativePath.includes("/" + p))) {
      skippedReport.ignoredDirectory += 1;
      skippedReport.totalSkipped += 1;
      continue;
    }

    if (entries.length >= opts.maxFileCount && !opts.truncateOnFileCap) {
      throw new Error(
        `Security Violation: Repository exceeds maximum file count limit of ${opts.maxFileCount}.`
      );
    }

    const ext = relativePath.includes(".") ? relativePath.split(".").pop()?.toLowerCase() : undefined;
    entries.push({
      path: relativePath,
      isBinary: ext ? BINARY_EXTENSIONS.has(ext) : false,
      ext,
      data: fileData
    });
  }

  // Large repositories: keep source first and drop translations, tests and docs before it
  const { kept, dropped } = selectWithinCap(entries, opts.maxFileCount);
  if (dropped > 0) {
    truncated = true;
    skippedReport.overFileCap += dropped;
    skippedReport.totalSkipped += dropped;
  }

  const files: RepositoryFile[] = [];
  for (const { path, isBinary, ext, data } of kept) {
    const tooLarge = !isBinary && data.length > opts.maxFileSize;
    if (isBinary) skippedReport.binary += 1;
    if (tooLarge) skippedReport.tooLarge += 1;
    if (isBinary || tooLarge) skippedReport.totalSkipped += 1;

    totalBytes += data.length;
    if (totalBytes > opts.maxTotalExtractedBytes) {
      throw new Error(`Extracted repository content exceeds maximum total size of ${(opts.maxTotalExtractedBytes / (1024 * 1024)).toFixed(0)} MB.`);
    }

    files.push({
      path,
      size: data.length,
      type: "blob",
      sha: "",
      language: detectLanguage(ext, path),
      extension: ext,
      isBinary
    });
    if (!isBinary && !tooLarge) contents.set(path, data.toString("utf-8"));
  }

  return {
    files,
    contents,
    totalFilesExtracted: files.length,
    totalBytesExtracted: totalBytes,
    truncated,
    skippedReport
  };
}
