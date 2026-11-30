#!/usr/bin/env node
// Polyglot Scan CLI — Cross-language ecosystem residual detection & adapter projection.
//
// Reads language manifests (package.json, requirements.txt, Cargo.toml, go.mod)
// from the project root, detects languages, selects adapters, and compares
// dependency sets across languages to surface cross-language residual conflicts.
//
// Zero external dependencies. Core logic lives in pure functions under #core/;
// this script owns file-system I/O and report rendering only.

import fs from 'node:fs';
import path from 'node:path';

import {
  detectLanguageByExtension,
  extractPolyglotImports,
  collectDependencies,
  normalizeDependencyKey,
} from '#core/domain/polyglot-ast.mjs';

import {
  comparePolyglotDependencies,
  computeResidualScore,
  classifyResidualSeverity,
} from '#core/domain/polyglot-residual.mjs';

import {
  detectLanguageFromManifest,
  detectLanguagesFromManifests,
  selectAdapterPath,
  buildAdapterConfig,
} from '#core/lib/adapter-factory.mjs';

// --- Manifest readers ------------------------------------------------------

const MANIFEST_FILES = ['package.json', 'requirements.txt', 'Cargo.toml', 'go.mod'];

function readManifest(rootDir, fileName) {
  const fullPath = path.join(rootDir, fileName);
  if (!fs.existsSync(fullPath)) return null;
  try {
    return fs.readFileSync(fullPath, 'utf8');
  } catch (_) {
    return null;
  }
}

function parseNodeDeps(content) {
  try {
    const pkg = JSON.parse(content);
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    return deps;
  } catch (_) {
    return {};
  }
}

function parsePythonDeps(content) {
  const deps = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^([A-Za-z0-9_.-]+)\s*(?:==|>=|<=|~=|!=|<|>|\[)/);
    if (m) deps[m[1]] = trimmed;
  }
  return deps;
}

function parseRustDeps(content) {
  const deps = {};
  const m = content.match(/^\[dependencies\]([\s\S]*?)(?:^\[|\z)/m);
  if (!m) return deps;
  const section = m[1];
  for (const line of section.split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*["']?([^"'\n]+)["']?/);
    if (kv) deps[kv[1]] = kv[2];
  }
  return deps;
}

function parseGoDeps(content) {
  const deps = {};
  const m = content.match(/^require\s*\(([\s\S]*?)\)/m) || content.match(/^require\s+([^\s]+)\s+v([^\s]+)/m);
  if (!m) return deps;
  const section = m[1] || '';
  for (const line of section.split(/\r?\n/)) {
    const kv = line.match(/^\s*([^\s]+)\s+v([^\s]+)/);
    if (kv) deps[kv[1]] = kv[2];
  }
  // Single-line require
  if (m[2]) deps[m[1]] = m[2];
  return deps;
}

function parseManifestContent(fileName, content) {
  switch (fileName) {
    case 'package.json': return parseNodeDeps(content);
    case 'requirements.txt': return parsePythonDeps(content);
    case 'Cargo.toml': return parseRustDeps(content);
    case 'go.mod': return parseGoDeps(content);
    default: return {};
  }
}

// --- Main ------------------------------------------------------------------

export function scanPolyglot(rootDir = process.cwd()) {
  const manifests = {};
  const manifestFiles = [];

  for (const fileName of MANIFEST_FILES) {
    const content = readManifest(rootDir, fileName);
    if (content) {
      manifests[fileName] = content;
      manifestFiles.push(fileName);
    }
  }

  const languages = detectLanguagesFromManifests(manifestFiles);
  const primaryLanguage = languages[0] || 'unknown';
  const adapterPath = selectAdapterPath(primaryLanguage);

  // Collect per-language dependency maps
  const depMaps = {};
  for (const fileName of manifestFiles) {
    const lang = detectLanguageFromManifest(fileName);
    depMaps[lang] = parseManifestContent(fileName, manifests[fileName]);
  }

  // Adapter config for primary language
  let allDeps = [];
  for (const lang of Object.keys(depMaps)) {
    allDeps = allDeps.concat(Object.keys(depMaps[lang]));
  }
  const normalized = [...new Set(allDeps.map(normalizeDependencyKey))];

  const adapterConfig = buildAdapterConfig(primaryLanguage, normalized);

  // Cross-language residual comparison (only meaningful with 2+ languages)
  let residual = null;
  if (languages.length >= 2) {
    const langKeys = Object.keys(depMaps);
    const depsA = depMaps[langKeys[0]] || {};
    const depsB = depMaps[langKeys[1]] || {};
    residual = comparePolyglotDependencies(depsA, depsB);
  }

  return {
    rootDir,
    manifestFiles,
    languages,
    primaryLanguage,
    adapter: adapterConfig,
    dependencyCount: normalized.length,
    dependencies: normalized.sort(),
    residual,
    generatedAt: new Date().toISOString(),
  };
}

function renderReport(result) {
  const lines = [];
  lines.push('[polyglot-scan] Cross-language ecosystem scan');
  lines.push(`  root: ${result.rootDir}`);
  lines.push(`  manifests: ${result.manifestFiles.join(', ') || '(none)'}`);
  lines.push(`  languages: ${result.languages.join(', ') || '(none)'}`);
  lines.push(`  primary: ${result.primaryLanguage}`);
  lines.push(`  adapter: ${result.adapter.adapter || '(none)'}`);
  lines.push(`  dependencies: ${result.dependencyCount}`);
  if (result.residual) {
    const r = result.residual;
    lines.push(`  residual score: ${r.score} (${r.severity})`);
    lines.push(`    added: ${r.added.join(', ') || '—'}`);
    lines.push(`    removed: ${r.removed.join(', ') || '—'}`);
    lines.push(`    drift: ${r.drift.length}`);
  } else {
    lines.push(`  residual: n/a (single language or no manifests)`);
  }
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('polyglot-scan.mjs')) {
  const targetDir = process.argv[2] || process.cwd();
  const result = scanPolyglot(targetDir);
  console.log(renderReport(result));
  console.log(JSON.stringify(result, null, 2));
}