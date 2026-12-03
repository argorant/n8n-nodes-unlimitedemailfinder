# Changelog

## 1.0.1 (2026-12-03)

- Package contact email updated. No change to the node.

## 1.0.0 (2026-12-01)

Initial public version.

- Email > Find finds the work email of one person from first and last name (or full name) and the company domain, and answers at once.
- List > Find sends all input items as one list (up to 100,000 people), waits for the results and returns one item per person, matched to the input item it came from, or returns the job at once.
- List > Get Job and List > Get Results read lists sent before.
- Account > Get shows the plan and its speed per minute.
- Use Only Statuses to keep, for example, only found emails.
- Usable as an AI agent tool.
- Busy answers (429 with Retry-After, 503) are retried automatically, and errors say what to do. A list that waits for a plan stops the node with a clear message and the job ID.
- Four workflow templates in `templates/`.
