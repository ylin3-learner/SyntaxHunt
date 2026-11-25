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

export function parseWebModule(code = '', filePath = 'sample.ts') {
  const script = extractScriptBlock(code, filePath)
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
    while ((m = re.exec(script)) !== null) {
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
    while ((m = re.exec(script)) !== null) {
      if (m.at(1)) exports.push({ kind, name: m.at(1) });
    }
  }

  return { filePath, imports: [...imports], exports };
}
