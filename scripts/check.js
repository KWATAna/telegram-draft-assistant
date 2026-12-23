import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (path.endsWith('.js')) {
      const result = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' });
      if (result.status !== 0) { process.stderr.write(result.stderr); process.exitCode = 1; }
    } else if (path.endsWith('.json')) JSON.parse(await readFile(path, 'utf8'));
  }
}
for (const dir of ['src', 'extension', 'tests', 'scripts']) await walk(join(root, dir));
if (!process.exitCode) console.log('JavaScript syntax and JSON files checked.');
