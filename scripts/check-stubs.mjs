// Fails if shipped code contains a stub marker that is not tracked in docs/TODO.md.
// Convention: mark any temporary/stubbed code with `TODO(stub:T-123)` and add "T-123" to TODO.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['src', 'tools'];
const todo = readFileSync('docs/TODO.md', 'utf8');
const marker = /TODO\(stub(?::(T-\d+))?\)/g;
const problems = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules' || name === 'output') continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|mjs|css)$/.test(name)) {
      const text = readFileSync(p, 'utf8');
      for (const m of text.matchAll(marker)) {
        const id = m[1];
        if (id === undefined)
          problems.push(`${p}: stub marker without an id (use TODO(stub:T-123))`);
        else if (!todo.includes(id)) problems.push(`${p}: ${id} is not listed in docs/TODO.md`);
      }
    }
  }
}
for (const r of roots) if (existsSync(r)) walk(r);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('check-stubs: ok');
