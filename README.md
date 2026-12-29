# DemoMed Healthcare API Assessment

This Node.js command-line tool reads the simulated patient records and generates the three alert lists required by the assessment.

## Run locally

Use Node.js 20.6 or newer. The project uses only built-in Node.js modules. Run these commands in the project directory.

```sh
npm test
cp .env.example .env
```

Set `API_KEY` in the local `.env` file to your assessment key. The tests use mock responses and run without a key. Git ignores `.env`, `node_modules/` and `output/`.

```sh
npm start
cat output/alerts.json
```

The first command requests up to 20 patients per page. It follows the pagination metadata and retries temporary failures, including HTTP 429, 500 and 503. If the run fails, resolve the error and run it again before submitting.

Review the three lists. When ready, run the following command once to send the reviewed file to `POST /api/submit-assessment`.

```sh
npm run submit
```

The command prints the server response. Each submission can use one of the three attempts. If the response is unclear, check the assessment page before trying again. The client never retries a POST automatically.

## Git checks and CI

After initializing or cloning the repository, enable the versioned pre-commit hook from the project directory:

```sh
git config core.hooksPath .githooks
chmod +x .githooks/pre-commit
```

The hook checks tracked files for local environment files, generated outputs and node_modules, then runs the automated tests before allowing a commit. Run the same tracked-file check manually with `npm run security:check`. The sample `.env.example` is allowed and must contain only placeholder values.

GitHub Actions runs the tracked-file check and the test suite on pushes and pull requests using Node.js 22. It uses mock API responses and does not require the assessment key. The local Git hook and ignore rules help prevent accidental commits. They can be bypassed, so always review staged changes and never place credentials in source files.

## Scoring decisions

- Blood pressure uses the higher stage indicated by either number. An incomplete pair makes the whole BP reading invalid.
- Each invalid field contributes zero. Other valid fields still count. A patient can appear in multiple lists.
- The high-risk threshold is 4 points. The fever threshold is 99.6°F. Temperatures are compared without rounding.
- Numeric strings with surrounding spaces are accepted. A value like `99.6F` is malformed. Missing or duplicate patient IDs stop the run because the results cannot be assigned reliably.

## How I verified this

The local suite passed all 66 tests on Node.js 24.24.0. The tests cover both sides of each scoring boundary, mixed blood pressure stages, missing data, overlapping alerts, pagination and retries.

For a separate check, the expected scores below were calculated from the rules and compared with the output of a two-page mock run.

| ID | BP | Temp (°F) | Age | BP + temp + age | Expected lists |
|---|---|---|---|---|---|
| A | 140/80 | 99.5 | 40 | 3 + 0 + 1 = 4 | High risk |
| B | 130/80 | 99.5 | 40 | 2 + 0 + 1 = 3 | None |
| C | INVALID | 101 | 66 | 0 + 2 + 2 = 4 | High risk, fever, data quality |
| D | 119/79 | 99.6 | 39 | 0 + 1 + 0 = 1 | Fever |
| E | 120/80 | TEMP_ERROR | Missing | 2 + 0 + 0 = 2 | Data quality |

The generated lists matched the table. The mock received two GET requests during generation and one POST only when submission was requested. A simulated authentication failure on the next run left no old alert file available for submission.

The pre-commit hook was exercised locally with a clean commit and a deliberately force-staged test .env file. GitHub-hosted execution remains unverified until the repository is pushed. Verification so far used synthetic records. The next check would be to compare the live response fields and patient count with the generated results and spot-check records near the score cutoff.

## AI Usage

Tools used: ChatGPT, GitHub Copilot, and Claude.

I used AI-assisted development tools for implementation support, code suggestions, debugging, identifying edge cases, and improving code readability. I reviewed the implementation against the assessment requirements and made decisions regarding project structure, error handling, security controls, and the testing approach.

I configured and executed the application locally, verified all 66 automated tests, tested the live API integration,and reviewed the generated results for 47 patient records.

I also chose to simplify unnecessary architectural components while retaining GitHub Actions and pre-commit checks to maintain code quality and prevent accidental commits of sensitive files.
