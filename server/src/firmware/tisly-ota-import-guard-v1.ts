/**
 * OTA で配るスクリプトの import を見る。
 * 同じ配信セットに入っているファイルは外部ではない。
 * セットに無い独自モジュールは失敗にする。
 * テンプレートと次期候補は config と
 * MicroPython 同梱だけを許す。
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** 基板の UF2 に入っている名前。リポジトリの独自ファイルではない。 */
export const FROZEN_MODULES = new Set([
  "__builtin__",
  "_thread",
  "array",
  "asyncio",
  "binascii",
  "bluetooth",
  "btree",
  "builtins",
  "collections",
  "errno",
  "framebuf",
  "gc",
  "hashlib",
  "io",
  "json",
  "machine",
  "math",
  "micropython",
  "neopixel",
  "network",
  "ntptime",
  "os",
  "random",
  "re",
  "requests",
  "rp2",
  "select",
  "socket",
  "ssl",
  "struct",
  "sys",
  "time",
  "uasyncio",
  "ubinascii",
  "uctypes",
  "uhashlib",
  "uio",
  "ujson",
  "uos",
  "urandom",
  "ure",
  "urequests",
  "uselect",
  "usocket",
  "ussl",
  "ustruct",
  "utime",
  "uzlib",
  "zlib",
]);

/**
 * 基板イメージに最初からある補助。
 * 配信セット外でも、新規の独自ファイルではない。
 */
export const BOARD_IMAGE_MODULES = new Set([
  "ethernet_init",
  "w5500_pins",
]);

/**
 * 板橋 main が温度と心拍再送だけ借りる。
 * 配信セットには足さない。新規ファイルは足さない。
 */
export const SHARED_OPTIONAL_MODULES = new Set([
  "toyoshima_security",
]);

export interface ImportHitV1 {
  line: number;
  module: string;
  names: string[];
}

export interface ImportViolationV1 {
  file: string;
  line: number;
  module: string;
}

export interface SiteFileMapV1 {
  siteKey: string;
  fileMap: Record<string, string>;
}

function blankNonCode(source: string): string {
  const chars = source.split("");
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    if (c === "#") {
      while (i < chars.length && chars[i] !== "\n") {
        chars[i] = " ";
        i += 1;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      const triple = source.slice(i, i + 3) === c + c + c;
      const mark = triple ? c + c + c : c;
      chars[i] = " ";
      if (triple) {
        chars[i + 1] = " ";
        chars[i + 2] = " ";
        i += 3;
      } else {
        i += 1;
      }
      while (i < chars.length) {
        if (!triple && chars[i] === "\\" && i + 1 < chars.length) {
          chars[i] = " ";
          if (chars[i + 1] !== "\n") chars[i + 1] = " ";
          i += chars[i] === "\n" ? 1 : 2;
          continue;
        }
        if (triple && source.slice(i, i + 3) === mark) {
          chars[i] = " ";
          chars[i + 1] = " ";
          chars[i + 2] = " ";
          i += 3;
          break;
        }
        if (!triple && chars[i] === c) {
          chars[i] = " ";
          i += 1;
          break;
        }
        if (chars[i] !== "\n") chars[i] = " ";
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return chars.join("");
}

function parenDelta(line: string): number {
  let delta = 0;
  for (const ch of line) {
    if (ch === "(") delta += 1;
    if (ch === ")") delta -= 1;
  }
  return delta;
}

function splitImportNames(raw: string): string[] {
  const text = raw.replace(/[()]/g, " ");
  const parts: string[] = [];
  for (const piece of text.split(",")) {
    const name = piece.trim();
    if (!name || name === "\\") continue;
    parts.push(name);
  }
  return parts;
}

function parseImport(stmt: string, line: number): ImportHitV1[] {
  const text = stmt.replace(/\\\s*\n/g, " ").replace(/\s+/g, " ").trim();
  if (text.startsWith("from ")) {
    const matched = /^from\s+(\.*)([A-Za-z_][A-Za-z0-9_\.]*)?\s+import\s+(.+)$/.exec(
      text
    );
    if (!matched) return [{ line, module: "?", names: [] }];
    const dots = matched[1] || "";
    const mod = matched[2] || "";
    const names = splitImportNames(matched[3] || "");
    if (dots) return [{ line, module: `${dots}${mod}`, names }];
    return [{ line, module: mod, names }];
  }
  const matched = /^import\s+(.+)$/.exec(text);
  if (!matched) return [];
  return splitImportNames(matched[1]).map((name) => {
    const mod = name.split(/\s+as\s+/)[0].trim();
    return { line, module: mod, names: [] };
  });
}

/** コメントと文字列を除いた import 文。 */
export function extractImports(source: string): ImportHitV1[] {
  const masked = blankNonCode(source);
  const lines = masked.split("\n");
  const hits: ImportHitV1[] = [];
  let buf = "";
  let start = 1;
  let depth = 0;
  let collecting = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!collecting) {
      if (!/^\s*(import|from)\s+/.test(line)) continue;
      buf = line;
      start = index + 1;
      depth = parenDelta(line);
      const cont = /\\\s*$/.test(line) || depth > 0;
      if (cont) {
        collecting = true;
        continue;
      }
      hits.push(...parseImport(buf, start));
      buf = "";
      continue;
    }
    buf += `\n${line}`;
    depth += parenDelta(line);
    if (depth <= 0 && !/\\\s*$/.test(line)) {
      collecting = false;
      hits.push(...parseImport(buf, start));
      buf = "";
    }
  }
  return hits;
}

function allowMapped(fileMap: Record<string, string>, allowed: Set<string>): void {
  const paths = [...Object.keys(fileMap), ...Object.values(fileMap)];
  for (const rel of paths) {
    const norm = rel.replace(/\\/g, "/").replace(/\.py$/, "");
    allowed.add(norm);
    allowed.add(norm.replace(/\//g, "."));
    const parts = norm.split("/");
    allowed.add(parts[parts.length - 1]);
    if (parts.length > 1) allowed.add(parts[0]);
  }
}

function importedName(raw: string): string {
  return raw.split(/\s+as\s+/)[0].trim();
}

/**
 * 許されないモジュール名を返す。
 * 空ならその import は通す。
 */
export function forbiddenModule(
  hit: ImportHitV1,
  allowed: Set<string>
): string | null {
  const module = hit.module;
  if (!module || module === "?" || module.startsWith(".")) return module || "relative";
  const root = module.split(".")[0];
  if (module === "lib") {
    for (const name of hit.names) {
      const sub = importedName(name);
      if (!sub || sub === "*") return "lib.*";
      const dotted = `lib.${sub}`;
      if (!allowed.has(dotted) && !allowed.has(sub)) return dotted;
    }
    return null;
  }
  if (allowed.has(module) || allowed.has(root)) return null;
  return module;
}

export function findImportViolations(
  source: string,
  allowed: Set<string>,
  file = "<memory>"
): ImportViolationV1[] {
  const found: ImportViolationV1[] = [];
  for (const hit of extractImports(source)) {
    const module = forbiddenModule(hit, allowed);
    if (module) found.push({ file, line: hit.line, module });
  }
  return found;
}

export function strictAllowSet(): Set<string> {
  const allowed = new Set(FROZEN_MODULES);
  allowed.add("config");
  return allowed;
}

export function bundleAllowSet(fileMap: Record<string, string>): Set<string> {
  const allowed = strictAllowSet();
  for (const name of BOARD_IMAGE_MODULES) allowed.add(name);
  for (const name of SHARED_OPTIONAL_MODULES) allowed.add(name);
  allowMapped(fileMap, allowed);
  return allowed;
}

export function firmwareRootV1(): string {
  return path.resolve(HERE, "../../../rp2350/firmware");
}

export function readSiteFileMapsV1(otaSource: string): SiteFileMapV1[] {
  const sites: SiteFileMapV1[] = [];
  const re =
    /siteKey:\s*"([a-z]+)"[\s\S]*?fileMap:\s*\{([\s\S]*?)\n\s*\}/g;
  let match = re.exec(otaSource);
  while (match) {
    const fileMap: Record<string, string> = {};
    const body = match[2];
    const pair = /"([^"]+)"\s*:\s*"([^"]+)"/g;
    let row = pair.exec(body);
    while (row) {
      fileMap[row[1]] = row[2];
      row = pair.exec(body);
    }
    sites.push({ siteKey: match[1], fileMap });
    match = re.exec(otaSource);
  }
  return sites;
}

export function strictFirmwarePaths(): string[] {
  const root = firmwareRootV1();
  return [
    path.join(root, "templates", "rp2350_standard_main.py"),
    path.join(root, "next", "toyoshima_nic_recover.py"),
    path.join(root, "tisly_core_main.py"),
  ];
}

/** 配信スクリプトと単一ファイル候補を調べる。 */
export function scanDeliveredFirmware(
  otaSource?: string
): ImportViolationV1[] {
  const root = firmwareRootV1();
  const otaPath = path.join(HERE, "tisly-rp2350-ota-v1.ts");
  const text = otaSource ?? fs.readFileSync(otaPath, "utf8");
  const sites = readSiteFileMapsV1(text);
  const violations: ImportViolationV1[] = [];
  for (const site of sites) {
    const allowed = bundleAllowSet(site.fileMap);
    const seen = new Set<string>();
    for (const srcName of Object.values(site.fileMap)) {
      if (seen.has(srcName)) continue;
      seen.add(srcName);
      const full = path.join(root, srcName);
      if (!fs.existsSync(full)) {
        violations.push({
          file: srcName,
          line: 1,
          module: "(missing)",
        });
        continue;
      }
      const source = fs.readFileSync(full, "utf8");
      violations.push(
        ...findImportViolations(source, allowed, `${site.siteKey}:${srcName}`)
      );
    }
  }
  const strict = strictAllowSet();
  for (const full of strictFirmwarePaths()) {
    if (!fs.existsSync(full)) {
      violations.push({ file: full, line: 1, module: "(missing)" });
      continue;
    }
    const rel = path.relative(root, full).replace(/\\/g, "/");
    violations.push(
      ...findImportViolations(fs.readFileSync(full, "utf8"), strict, rel)
    );
  }
  return violations;
}
