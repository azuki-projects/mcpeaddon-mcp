'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = ['index.js', 'src', 'public/js', 'tests'];
const IGNORE = new Set(['node_modules', '.git', 'data', 'dist']);

function collectJsFiles(entry, out = []) {
  const full = path.join(ROOT, entry);
  if (!fs.existsSync(full)) return out;
  const stat = fs.statSync(full);
  if (stat.isFile() && entry.endsWith('.js')) {
    out.push(full);
    return out;
  }
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(full)) {
      if (IGNORE.has(name)) continue;
      const rel = path.join(entry, name);
      collectJsFiles(rel, out);
    }
  }
  return out;
}

const files = TARGETS.flatMap((t) => collectJsFiles(t));
let failures = 0;

for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  // Skip ES module syntax validation for browser ES modules (e.g., modelEditor.js if any)
  if (/^\s*(import|export)\s/m.test(src) && file.includes(path.join('public', 'js'))) {
    continue;
  }
  try {
    new vm.Script(src, { filename: file });
  } catch (err) {
    failures += 1;
    console.error(`Syntax error in ${path.relative(ROOT, file)}: ${err.message}`);
  }
}

if (failures > 0) {
  process.exit(1);
}
console.log(`Syntax check passed for ${files.length} JavaScript files.`);
