import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPrompt } from './prompt.js';

export const resultSchema = {
  type: 'object', additionalProperties: false,
  properties: { draft: { type: 'string' }, needsReview: { type: 'boolean' }, note: { type: 'string' } },
  required: ['draft', 'needsReview', 'note'],
};

export function validateResult(result) {
  if (!result || typeof result.draft !== 'string' || !result.draft.trim() || result.draft.length > 8000
    || typeof result.needsReview !== 'boolean' || typeof result.note !== 'string' || result.note.length > 2000) {
    throw new Error('Codex returned an invalid draft');
  }
  return result;
}

export async function generate(snapshot) {
  const prompt = await buildPrompt(snapshot);
  const directory = await mkdtemp(join(tmpdir(), 'telegram-draft-'));
  const schemaFile = join(directory, 'schema.json');
  const resultFile = join(directory, 'result.json');
  await writeFile(schemaFile, JSON.stringify(resultSchema), { mode: 0o600 });
  try {
    await new Promise((resolve, reject) => {
      // No shell, no user MCP configuration, no browser/app/shell tools, no persisted conversation.
      const child = spawn(process.env.CODEX_BIN || 'codex', [
        'exec', '--ignore-user-config', '--no-subagents', '--no-read-memories', '--ephemeral',
        '--sandbox', 'read-only', '--web-search', 'disabled', '--skip-git-repo-check',
        '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'apps',
        '--disable', 'browser_use', '--disable', 'computer_use', '--disable', 'image_generation',
        '--output-schema', schemaFile, '--output-last-message', resultFile, '--color', 'never', '-',
      ], { cwd: directory, stdio: ['pipe', 'ignore', 'ignore'], shell: false });
      let timedOut = false;
      const timeout = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 180_000);
      child.on('error', () => { clearTimeout(timeout); reject(new Error('Cannot launch Codex. Check CODEX_BIN and codex login status.')); });
      child.on('exit', (code) => {
        clearTimeout(timeout);
        if (timedOut) reject(new Error('Codex timed out; retry from the panel.'));
        else if (code !== 0) reject(new Error('Codex failed. Check codex login status, CLI compatibility and usage limits.'));
        else resolve();
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
    return validateResult(JSON.parse(await readFile(resultFile, 'utf8')));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
