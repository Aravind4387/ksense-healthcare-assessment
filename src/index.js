import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createApi } from './api.js';
import { createAlerts } from './scoring.js';

const alertsFile = 'output/alerts.json';

async function main() {
  const submit = process.argv.includes('--submit');
  if (!submit) {
    // A failed run must not leave an old payload ready to submit.
    await rm(alertsFile, { force: true });
  }

  const api = createApi({ apiKey: process.env.API_KEY });
  if (submit) {
    const text = await readFile(alertsFile, 'utf8');
    const result = await api.submitAlerts(JSON.parse(text));
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const patients = await api.getAllPatients();
  if (!patients.length) throw new Error('No patient records returned. Check the API response.');

  const alerts = createAlerts(patients);
  await mkdir('output', { recursive: true, mode: 0o700 });
  await writeFile(alertsFile, JSON.stringify(alerts, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600
  });

  console.log(`Processed ${patients.length} patients.`);
  for (const [category, ids] of Object.entries(alerts)) {
    console.log(`${category}: ${ids.length}`);
  }
  console.log(`Review ${alertsFile} before submitting. No submission was made.`);
}

main().catch(error => {
  if (error.code === 'ENOENT') {
    console.error('Run npm start to generate output/alerts.json first.');
  } else if (error instanceof SyntaxError) {
    console.error('Invalid JSON. Check the alert file or API response.');
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
});
