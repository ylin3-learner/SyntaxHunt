/**
 * Polyglot AST Parser — Zero-dependency, zero-I/O cross-language syntax inspection.
 *
 * All functions are deterministic pure functions: same inputs -> same outputs.
 * No fs, no child_process, no Date.now(), no Math.random().
 *
 * Parsers are regex-based fallbacks (no tree-sitter / external grammar deps) so the
 * harness remains installable in any Node.js ESM environment regardless of the
 * target project's language toolchain.
 *
 * Return shape mirrors core/adapters/web-ts.adapter.mjs for named-export parity:
 *   { filePath, parser, imports: string[], exports: [{kind, name}], branchCount }
 */

// --- Language detection by file extension ----------------------------------

export function detectLanguageByExtension(filePath = '') {
  const ext = filePath.toLowerCase().replace(/.*\./, '');
  switch (ext) {
    case 'py': return 'python';
    case 'go': return 'go';
    case 'rs': return 'rust';
    case 'ts':
    case 'tsx': return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs': return 'javascript';
    default: return 'unknown';
  }
}

// --- Helpers ---------------------------------------------------------------

function trimComments(code, lang) {
  let cleaned = code;
  if (lang === 'python') {
    cleaned = cleaned.replace(/#[^\n]*/g, '');
  } else if (lang === 'go' || lang === 'rust' || lang === 'typescript' || lang === 'javascript') {
    cleaned = cleaned
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
  }
  return cleaned;
}

function extractQuotedStrings(line) {
  const strings = [];
  const re = /["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(line)) !== null) strings.push(m[1]);
  return strings;
}

// --- Python ----------------------------------------------------------------

function parsePython(code, filePath) {
  const imports = new Set();
  const exports = [];
  let branchCount = 0;

  for (const rawLine of code.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    // import foo.bar.baz
    const m1 = line.match(/^import\s+([\w.]+)/);
    if (m1) { imports.add(m1[1]); continue; }

    // from foo.bar import baz
    const m2 = line.match(/^from\s+([\w.]+)\s+import/);
    if (m2) { imports.add(m2[1]); continue; }

    if (/^\s*(if|elif|else|for|while|try|except|with|match|case)\b/.test(line)) branchCount++;

    const mDef = line.match(/^def\s+([A-Za-z_]\w*)/);
    if (mDef) exports.push({ kind: 'function', name: mDef[1] });
    const mCls = line.match(/^class\s+([A-Za-z_]\w*)/);
    if (mCls) exports.push({ kind: 'class', name: mCls[1] });
  }

  return { filePath, parser: 'python-regex', imports: [...imports], exports, branchCount };
}

// --- Go --------------------------------------------------------------------

function parseGo(code, filePath) {
  const imports = new Set();
  const exports = [];
  let branchCount = 0;

  const blockRe = /import\s*\(([\s\S]*?)\)/g;
  let blockM;
  while ((blockM = blockRe.exec(code)) !== null) {
    const inner = blockM[1];
    const strRe = /"([^"]+)"/g;
    let strM;
    while ((strM = strRe.exec(inner)) !== null) imports.add(strM[1]);
  }
  const singleRe = /import\s+"([^"]+)"/g;
  let singleM;
  while ((singleM = singleRe.exec(code)) !== null) imports.add(singleM[1]);

  for (const rawLine of code.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^\s*(if|for|switch|select|case|default)\b/.test(line)) branchCount++;
    const mFunc = line.match(/^func\s+([A-Za-z_]\w*)/);
    if (mFunc) exports.push({ kind: 'function', name: mFunc[1] });
    const mType = line.match(/^type\s+([A-Za-z_]\w*)\s/);
    if (mType) exports.push({ kind: 'type', name: mType[1] });
  }

  return { filePath, parser: 'go-regex', imports: [...imports], exports, branchCount };
}

// --- Rust ------------------------------------------------------------------

function parseRust(code, filePath) {
  const imports = new Set();
  const exports = [];
  let branchCount = 0;

  const useRe = /^\s*use\s+([\w:]+)/gm;
  let useM;
  while ((useM = useRe.exec(code)) !== null) imports.add(useM[1]);

  const crateRe = /^\s*extern\s+crate\s+([A-Za-z_]\w*)/gm;
  let crateM;
  while ((crateM = crateRe.exec(code)) !== null) imports.add(crateM[1]);

  for (const rawLine of code.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^\s*(if|for|while|loop|match|let|const|fn)\b/.test(line)) branchCount++;
    const mFn = line.match(/^fn\s+([A-Za-z_]\w*)/);
    if (mFn) exports.push({ kind: 'function', name: mFn[1] });
    const mStruct = line.match(/^struct\s+([A-Za-z_]\w*)/);
    if (mStruct) exports.push({ kind: 'class', name: mStruct[1] });
    const mEnum = line.match(/^enum\s+([A-Za-z_]\w*)/);
    if (mEnum) exports.push({ kind: 'enum', name: mEnum[1] });
    const mTrait = line.match(/^trait\s+([A-Za-z_]\w*)/);
    if (mTrait) exports.push({ kind: 'interface', name: mTrait[1] });
  }

  return { filePath, parser: 'rust-regex', imports: [...imports], exports, branchCount };
}

// --- JavaScript / TypeScript (regex fallback, mirrors web-ts.adapter) -----

function parseJsLike(code, filePath) {
  const stripped = trimComments(code, detectLanguageByExtension(filePath));
  const imports = new Set();
  const exports = [];
  let branchCount = 0;

  const importPatterns = [
    new RegExp('(?:import|export)\\s+(?:type\\s+)?(?:[\\s\\S]*?\\s+from\\s+)?[\\x27\\"]([^\\x27\\"]+)[\\x27\\"]', 'g'),
    new RegExp('import\\s*\\(\\s*[\\x27\\"]([^\\x27\\"]+)[\\x27\\"]\\s*\\)', 'g'),
    new RegExp('require\\s*\\(\\s*[\\x27\\"]([^\\x27\\"]+)[\\x27\\"]\\s*\\)', 'g'),
  ];
  for (const re of importPatterns) {
    let m;
    while ((m = re.exec(stripped)) !== null) {
      if (m[1]) imports.add(m[1]);
    }
  }

  const exportPatterns = [
    { kind: 'function', re: new RegExp('export\\s+(?:async\\s+)?function\\s+([a-zA-Z0-9_$]+)', 'g') },
    { kind: 'const', re: new RegExp('export\\s+(?:const|let|var)\\s+([a-zA-Z0-9_$]+)', 'g') },
    { kind: 'class', re: new RegExp('export\\s+class\\s+([a-zA-Z0-9_$]+)', 'g') },
    { kind: 'interface', re: new RegExp('export\\s+interface\\s+([a-zA-Z0-9_$]+)', 'g') },
    { kind: 'type', re: new RegExp('export\\s+type\\s+([a-zA-Z0-9_$]+)', 'g') },
  ];
  for (const { kind, re } of exportPatterns) {
    let m;
    while ((m = re.exec(stripped)) !== null) {
      if (m[1]) exports.push({ kind, name: m[1] });
    }
  }

  branchCount = (stripped.match(/\b(if|else if|case|while|for|catch)\b/g) || []).length;
  return { filePath, parser: 'js-regex', imports: [...imports], exports, branchCount };
}

// --- Public API ------------------------------------------------------------

/**
 * Extract imports, exports, and branch count from source code of any supported
 * language. Falls back to regex when no tree-sitter / compiler AST is available.
 *
 * @param {string} code - Source file content
 * @param {string} filePath - Path used to infer language and label output
 * @returns {{filePath:string, parser:string, imports:string[], exports:{kind:string,name:string}[], branchCount:number}}
 */
export function extractPolyglotImports(code = '', filePath = 'sample') {
  const lang = detectLanguageByExtension(filePath);
  switch (lang) {
    case 'python': return parsePython(code, filePath);
    case 'go': return parseGo(code, filePath);
    case 'rust': return parseRust(code, filePath);
    case 'typescript':
    case 'javascript': return parseJsLike(code, filePath);
    default:
      return parseJsLike(code, filePath);
  }
}

/**
 * Normalize an import specifier into a dependency key (drop version/subpath noise
 * where possible so cross-language comparison is meaningful).
 */
export function normalizeDependencyKey(specifier = '') {
  let key = String(specifier).trim();
  const slash = key.indexOf('/');
  if (slash > 0) key = key.slice(0, slash);
  return key.toLowerCase();
}

/**
 * Collect all normalized dependency keys from parsed module results.
 */
export function collectDependencies(parsedModules) {
  const keys = new Set();
  for (const mod of parsedModules) {
    if (mod && Array.isArray(mod.imports)) {
      for (const imp of mod.imports) keys.add(normalizeDependencyKey(imp));
    }
  }
  return [...keys];
}