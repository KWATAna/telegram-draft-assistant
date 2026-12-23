import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generate } from '../src/generator.js';

test('CLI bridge passes isolated flags and parses a structured draft', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fake-codex-'));
  const binary = join(dir, 'codex');
  await writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
for (const flag of ['--ignore-user-config', '--no-subagents', '--no-read-memories', '--ephemeral', '--output-schema']) {
  if (!args.includes(flag)) process.exit(2);
}
if (!args.includes('shell_tool') || !args.includes('apps') || !args.includes('read-only')) process.exit(3);
let prompt = '';
process.stdin.on('data', data => prompt += data);
process.stdin.on('end', () => {
  if (!prompt.includes('Motivational Interviewing')) process.exit(4);
  fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify({draft:'Що для тебе зараз найважливіше?',needsReview:false,note:''}));
});
`, { mode: 0o700 });
  const previous = process.env.CODEX_BIN;
  process.env.CODEX_BIN = binary;
  try {
    const result = await generate({ chatId: '123', title: 'Test', messages: [{ id: 1, role: 'contact', text: 'Не знаю' }] });
    assert.equal(result.draft, 'Що для тебе зараз найважливіше?');
  } finally {
    if (previous === undefined) delete process.env.CODEX_BIN; else process.env.CODEX_BIN = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
