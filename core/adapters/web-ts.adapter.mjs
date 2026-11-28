import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tsCache = new Map();

export async function preloadTsCompiler(rootDir = process.cwd()) {
  const key = path.resolve(rootDir);
  if (tsCache.has(key)) return tsCache.get(key);
  const tsEntry = path.join(key, 'node_modules', 'typescript', 'lib', 'typescript.js');
  if (!fs.existsSync(tsEntry)) {
    tsCache.set(key, null);
    return null;
  }
  try {
    const mod = await import(pathToFileURL(tsEntry).href);
    const tsMod = mod.default || mod;
    tsCache.set(key, tsMod);
    return tsMod;
  } catch (_) {
    tsCache.set(key, null);
    return null;
  }
}

export function resolveTsCompiler(rootDir = process.cwd()) {
  const key = path.resolve(rootDir);
  return tsCache.get(key) || null;
}

export function extractScriptBlock(code, filePath = '') {
  if (String(filePath).endsWith('.vue')) {
    const scripts = [];
    const regex = new RegExp('<script[^>]*>([\\s\\S]*?)<\\/script>', 'gi');
    let m;
    while ((m = regex.exec(code)) !== null) {
      if (m.at(1)) scripts.push(m.at(1));
    }
    return scripts.join('\n');
  }
  return code;
}

export function parseWithTsAst(ts, script, filePath = 'sample.ts') {
  const isTsx = filePath.endsWith('.tsx') || filePath.endsWith('.jsx');
  const scriptKind = isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, script, ts.ScriptTarget.Latest, true, scriptKind);

  const imports = new Set();
  const exports = [];
  let branchCount = 0;

  const hasExportModifier = (node) =>
    Array.isArray(node.modifiers) && node.modifiers.some(m => m.kind === ts.SyntaxKind.ExportKeyword);

  function visit(node) {
    if (!node) return;

    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.add(node.moduleSpecifier.text);
    }

    if (ts.isCallExpression(node) && node.arguments.length >= 1 && ts.isStringLiteral(node.arguments.at(0))) {
      const argText = node.arguments.at(0).text;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        imports.add(argText);
      } else if (ts.isIdentifier(node.expression) && node.expression.escapedText === 'require') {
        imports.add(argText);
      }
    }

    if (hasExportModifier(node)) {
      if (ts.isFunctionDeclaration(node) && node.name) {
        exports.push({ kind: 'function', name: node.name.escapedText });
      } else if (ts.isClassDeclaration(node) && node.name) {
        exports.push({ kind: 'class', name: node.name.escapedText });
      } else if (ts.isInterfaceDeclaration(node) && node.name) {
        exports.push({ kind: 'interface', name: node.name.escapedText });
      } else if (ts.isTypeAliasDeclaration(node) && node.name) {
        exports.push({ kind: 'type', name: node.name.escapedText });
      } else if (ts.isEnumDeclaration(node) && node.name) {
        exports.push({ kind: 'enum', name: node.name.escapedText });
      } else if (ts.isVariableStatement(node) && node.declarationList?.declarations) {
        for (const decl of node.declarationList.declarations) {
          if (decl.name && ts.isIdentifier(decl.name)) {
            exports.push({ kind: 'const', name: decl.name.escapedText });
          }
        }
      }
    }

    if (
      node.kind === ts.SyntaxKind.IfStatement ||
      node.kind === ts.SyntaxKind.CaseClause ||
      node.kind === ts.SyntaxKind.ConditionalExpression ||
      node.kind === ts.SyntaxKind.CatchClause ||
      node.kind === ts.SyntaxKind.WhileStatement ||
      node.kind === ts.SyntaxKind.ForStatement ||
      node.kind === ts.SyntaxKind.ForOfStatement ||
      node.kind === ts.SyntaxKind.ForInStatement
    ) {
      branchCount++;
    }

    ts.forEachChild(node, visit);
  }

  ts.forEachChild(sf, visit);
  return { filePath, parser: 'typescript-ast', imports: [...imports], exports, branchCount };
}

export function parseWebModule(code = '', filePath = 'sample.ts', { rootDir = process.cwd(), tsOverride = null } = {}) {
  const script = extractScriptBlock(code, filePath);
  const ts = tsOverride || resolveTsCompiler(rootDir);

  if (ts && /\.(ts|tsx|js|jsx|mjs|cjs|vue)$/i.test(filePath)) {
    try {
      return parseWithTsAst(ts, script, filePath);
    } catch (_) {}
  }

  const stripped = script
    .replace(new RegExp('\\/\\*[\\s\\S]*?\\*\\/', 'g'), '')
    .replace(new RegExp('\\/\\/.*', 'g'), '');

  const imports = new Set();
  const importPatterns = [
    new RegExp('(?:import|export)\\s+(?:type\\s+)?(?:[\\s\\S]*?\\s+from\\s+)?[\x27"]([^\x27"]+)[\x27"]', 'g'),
    new RegExp('import\\s*\\(\\s*[\x27"]([^\x27"]+)[\x27"]\\s*\\)', 'g'),
    new RegExp('require\\s*\\(\\s*[\x27"]([^\x27"]+)[\x27"]\\s*\\)', 'g'),
  ];
  for (const re of importPatterns) {
    let m;
    while ((m = re.exec(stripped)) !== null) {
      if (m.at(1)) imports.add(m.at(1));
    }
  }

  const exports = [];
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
      if (m.at(1)) exports.push({ kind, name: m.at(1) });
    }
  }

  const branchCount = (stripped.match(/\b(if|else if|case|while|for|catch)\b/g) || []).length;
  return { filePath, parser: 'regex-fallback', imports: [...imports], exports, branchCount };
}
