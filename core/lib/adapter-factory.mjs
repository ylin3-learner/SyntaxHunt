/**
 * Adapter Factory — Zero-dependency, zero-I/O cross-language adapter selection.
 *
 * All functions are deterministic pure functions: same inputs -> same outputs.
 * No fs, no child_process, no Date.now(), no Math.random().
 *
 * Maps detected project language / manifest files to adapter entry points and
 * builds adapter configuration payloads. The actual file-system projection is
 * owned by the CLI layer (.harness/scripts/polyglot-scan.mjs); this module
 * only computes decisions.
 */

// --- Language detection ----------------------------------------------------

export const MANIFEST_LANGUAGE_MAP = {
  'package.json': 'node',
  'package-lock.json': 'node',
  'requirements.txt': 'python',
  'pyproject.toml': 'python',
  'Pipfile': 'python',
  'Cargo.toml': 'rust',
  'Cargo.lock': 'rust',
  'go.mod': 'go',
  'go.sum': 'go',
};

/**
 * Detect project language from a manifest file name.
 * @param {string} fileName - e.g. 'package.json', 'Cargo.toml'
 * @returns {'node'|'python'|'go'|'rust'|'unknown'}
 */
export function detectLanguageFromManifest(fileName = '') {
  return MANIFEST_LANGUAGE_MAP[fileName] || 'unknown';
}

/**
 * Detect project language from manifest file contents (fallback heuristics).
 * @param {string} content - File text content
 * @param {string} fileName - File name for primary lookup
 * @returns {'node'|'python'|'go'|'rust'|'unknown'}
 */
export function detectLanguageFromContent(content = '', fileName = '') {
  const byName = detectLanguageFromManifest(fileName);
  if (byName !== 'unknown') return byName;

  const lower = String(content).toLowerCase();
  if (lower.includes('from ') || lower.includes('import ') && lower.includes('.py')) return 'python';
  if (/^module\s+/m.test(lower) || lower.includes('go 1.') || lower.includes('go ')) return 'go';
  if (lower.includes('fn main') || lower.includes('use std') || lower.includes('extern crate')) return 'rust';
  if (lower.includes('"dependencies"') || lower.includes('"name"') || lower.includes('"version"')) return 'node';
  return 'unknown';
}

// --- Adapter selection -----------------------------------------------------

export const LANGUAGE_ADAPTER_MAP = {
  'node': 'core/adapters/web-ts.adapter.mjs',
  'python': 'core/adapters/web-ts.adapter.mjs',
  'go': 'core/adapters/web-ts.adapter.mjs',
  'rust': 'core/adapters/web-ts.adapter.mjs',
};

/**
 * Select the adapter entry point for a detected language. Currently all
 * languages route through the shared regex AST adapter until dedicated
 * per-language AST parsers are added.
 * @param {'node'|'python'|'go'|'rust'|'unknown'} language
 * @returns {string|null} Adapter module path, or null if unknown.
 */
export function selectAdapterPath(language = 'unknown') {
  return LANGUAGE_ADAPTER_MAP[language] || null;
}

/**
 * Build an adapter configuration payload for a language + dependency set.
 * Does not write files; returns a plain object for the CLI layer to consume.
 * @param {'node'|'python'|'go'|'rust'|'unknown'} language
 * @param {string[]} dependencies - Normalized dependency keys
 * @param {Record<string,string>} versions - Optional name -> version map
 * @returns {{language:string, adapter:string, dependencyCount:number, dependencies:string[], versions:Record<string,string>}}
 */
export function buildAdapterConfig(language = 'unknown', dependencies = [], versions = {}) {
  const adapter = selectAdapterPath(language);
  return {
    language,
    adapter: adapter || null,
    dependencyCount: dependencies.length,
    dependencies: [...dependencies].sort(),
    versions: { ...versions },
  };
}

// --- Manifest key set detection --------------------------------------------

/**
 * Given a list of manifest file names present in a project, compute the set of
 * detected languages.
 * @param {string[]} manifestFiles
 * @returns {string[]} Unique sorted language list
 */
export function detectLanguagesFromManifests(manifestFiles = []) {
  const langs = new Set();
  for (const f of manifestFiles) {
    const lang = detectLanguageFromManifest(f);
    if (lang !== 'unknown') langs.add(lang);
  }
  return [...langs].sort();
}