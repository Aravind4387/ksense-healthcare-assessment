import { execFileSync } from 'node:child_process';

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0').filter(Boolean);

const blocked = files.filter(file => {
  const parts = file.split('/');
  const name = parts.at(-1);
  return parts.includes('output') || parts.includes('node_modules') ||
    (name !== '.env.example' && (name === '.env' || name.startsWith('.env.')));
});

if (blocked.length) {
  console.error('Blocked tracked files:');
  for (const file of blocked) console.error(file);
  console.error('Remove them from the Git index before committing.');
  process.exitCode = 1;
} else {
  console.log('No forbidden files tracked by Git.');
}
