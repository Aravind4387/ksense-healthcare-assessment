import { setTimeout as sleep } from 'node:timers/promises';

const baseUrl = 'https://assessment.ksensetech.com/api';
const retryable = new Set([429, 500, 502, 503, 504]);

function retryDelay(header, attempt) {
  if (header && /^\d+$/.test(header)) return Number(header) * 1000;

  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return 500 * 2 ** attempt;
}

function readPage(body, page) {
  const records = body?.data?.patients ?? body?.data?.data ?? body?.data ??
    body?.patients ?? body?.results;
  const pagination = body?.pagination ?? body?.data?.pagination;
  if (!Array.isArray(records) || !pagination) throw new Error('Missing data or pagination');

  const { total, totalPages, hasNext } = pagination;
  if (pagination.page != null && Number(pagination.page) !== page) {
    throw new Error('Unexpected page number');
  }

  let more = hasNext;
  if (totalPages != null) {
    const pages = Number(totalPages);
    if (!Number.isInteger(pages) || pages < page) throw new Error('Invalid page count');
    more = page < pages;
    if (typeof hasNext === 'boolean' && hasNext !== more) {
      throw new Error('Conflicting page counts');
    }
  }

  if (typeof more !== 'boolean' || (more && !records.length)) {
    throw new Error('Incomplete pagination');
  }
  if (total != null && (!Number.isInteger(Number(total)) || Number(total) < 0)) {
    throw new Error('Invalid patient count');
  }
  return { records, more, total: total == null ? null : Number(total) };
}

function validateAlerts(alerts) {
  const categories = ['high_risk_patients', 'fever_patients', 'data_quality_issues'];
  if (!alerts || Object.keys(alerts).length !== categories.length) {
    throw new Error('Expected three alert lists');
  }
  for (const category of categories) {
    const ids = alerts[category];
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id.trim() || id !== id.trim())) {
      throw new Error(`Invalid list of patient IDs in ${category}`);
    }
    if (new Set(ids).size !== ids.length) throw new Error(`Duplicate ID in ${category}`);
  }
}

export function createApi({ apiKey, fetchImpl = fetch, wait = sleep, maxAttempts = 5 } = {}) {
  if (!apiKey?.trim() || apiKey.trim() === 'replace_with_your_assessment_key') {
    throw new Error('Set API_KEY in .env before running the assessment.');
  }
  const headers = { 'x-api-key': apiKey.trim(), Accept: 'application/json' };

  async function getPage(page) {
    const url = `${baseUrl}/patients?page=${page}&limit=20`;
    let reason;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let response;
      try {
        response = await fetchImpl(url, {
          headers,
          signal: AbortSignal.timeout(15000),
          redirect: 'error'
        });
        if (response.ok) return readPage(await response.json(), page);
        reason = `HTTP ${response.status}`;
        await response.body?.cancel();
      } catch (error) {
        reason = error instanceof SyntaxError ? 'Invalid JSON' : error.message;
      }

      if (response && !response.ok && !retryable.has(response.status)) {
        throw new Error(`GET page ${page} failed with HTTP ${response.status}`);
      }
      if (attempt + 1 < maxAttempts) {
        const delay = retryDelay(response?.headers.get('retry-after'), attempt);
        if (delay > 120000) throw new Error('Rate limited. Try again later.');
        await wait(delay);
      }
    }
    throw new Error(`Could not retrieve page ${page} after ${maxAttempts} attempts (${reason})`);
  }

  async function getAllPatients() {
    const patients = [];
    let expectedTotal = null;

    for (let page = 1; page <= 1000; page++) {
      const { records, total, more } = await getPage(page);
      if (total !== null) {
        if (expectedTotal !== null && expectedTotal !== total) {
          throw new Error('Patient total changed during pagination');
        }
        expectedTotal = total;
      }
      patients.push(...records);
      if (!more) {
        if (expectedTotal !== null && patients.length !== expectedTotal) {
          throw new Error('Incomplete or inconsistent patient count');
        }
        return patients;
      }
      await wait(300);
    }
    throw new Error('Pagination did not terminate');
  }

  async function submitAlerts(alerts) {
    validateAlerts(alerts);
    // A timed-out POST may already have consumed one of the three attempts.
    let response;
    try {
      response = await fetchImpl(`${baseUrl}/submit-assessment`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(alerts),
        signal: AbortSignal.timeout(30000),
        redirect: 'error'
      });
      if (response.ok) {
        const result = await response.json();
        if (result?.success === true) return result;
      }
    } catch {
      throw new Error('Submission outcome unknown. Check the assessment page before retrying.');
    }
    throw new Error(`Submission unconfirmed (HTTP ${response.status}). Check the assessment page.`);
  }

  return { getAllPatients, submitAlerts };
}
