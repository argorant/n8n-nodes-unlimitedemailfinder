# n8n-nodes-unlimitedemailfinder

Find work email addresses in n8n with [Unlimited Email Finder](https://unlimitedemailfinder.com). Give it a name and a company domain and get back the work email, a status and a confidence. **Every plan is unlimited; plans differ only in speed.** Find emails for every lead, every account list and every new contact as often as you like.

Each person comes back `found`, `catch_all` or `not_found`, with a confidence from 0 to 100 and the address format of the company (`pattern`).

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Output](#output) · [Use cases](#use-cases) · [Templates](#templates) · [Compatibility](#compatibility)

## Installation

On n8n Cloud and self-hosted n8n, open the nodes panel, search for **Unlimited Email Finder** and install it.

On self-hosted n8n you can also go to **Settings > Community Nodes > Install** and enter `n8n-nodes-unlimitedemailfinder`. The n8n [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) has the details.

## Credentials

1. Sign in at [app.unlimitedemailfinder.com](https://app.unlimitedemailfinder.com) and open **API keys**.
2. Create a key (it starts with `uf_`).
3. In n8n, create a **Unlimited Email Finder API** credential and paste the key. n8n tests it right away.

## Operations

| Resource | Operation | What it does |
| --- | --- | --- |
| Email | Find | Finds the work email of one person per input item and returns the result at once. |
| List | Find | Sends the people of all input items as one list (up to 100,000, the same person at the same company is looked up once). With **Wait for Results** on, it waits until the list is done and returns one item per person. Off, it returns the job right away. |
| List | Get Job | Status and counts of a list you sent before. |
| List | Get Results | Result rows of a list, one item per person, with Return All or a limit. |
| Account | Get | Your plan and its speed per minute. |

Email > Find and List > Find take the same fields.

- **Name Format** is either First and Last Name (two fields) or Full Name (one field, titles like Dr. are dropped).
- **First Name**, **Last Name** or **Full Name** hold the name, for example `{{ $json.first_name }}`.
- **Company Domain** is the domain, like `amazon.com`. A website link or any address at the company works too.

List > Find and Get Results have a few options.

- **Only Statuses** returns only the people you want, for example only `found` ones.
- **Max Wait (Minutes)** and **Check Every (Seconds)** set how long List > Find waits and how often it asks. If a list is not done in time, the node stops with the job ID so you can read it later with Get Job and Get Results.

For a handful of people, use Email > Find. For dozens or more, use List > Find. A list moves at your plan's full speed and needs one call instead of one per person.

The node is also usable as a tool for the n8n AI Agent.

When Unlimited Email Finder answers busy (429 with Retry-After, or 503), the node waits and tries again by itself. Errors say what to do, for a wrong key, no active plan, a domain without a mail server or too many lists in progress.

## Output

Email > Find returns the name you sent plus the result:

```json
{
  "first_name": "Maya",
  "last_name": "Chen",
  "email": "maya.chen@amazon.com",
  "status": "found",
  "confidence": 96,
  "pattern": "first.last",
  "domain": "amazon.com",
  "checked": "2026-12-01T10:00:00.000Z"
}
```

Each item of List > Find and Get Results has `first_name`, `last_name`, `domain`, `email`, `status`, `confidence` and `pattern`. List > Find adds `job_id`.

| status | Meaning | Typical next step |
| --- | --- | --- |
| `found` | A work email was found for this person. | Use it. |
| `catch_all` | The company accepts every address, so `email` is the most likely address, with a lower confidence. | Use it with care, or check it again later. |
| `not_found` | No email was found for this person. `email` is null. | Try another contact at the company. |

`confidence` goes from 0 to 100 and says how sure the answer is that the email reaches this person. `pattern` is the address format, like `first.last`, `flast` or `first`, and null when nothing was found.

## Use cases

1. **Fill in missing emails in a Google Sheet.** A schedule picks the rows with a name and a company but no email, finds them as one list and writes email, status and confidence back.
2. **Turn a list of names into a sendable list.** Upload a CSV from a trade show, LinkedIn or a webinar and get a file with the emails that were found.
3. **Find the email of a new lead right away.** A form or CRM sends a name and a website; the node finds the work email before the lead reaches your sequence.
4. **Build account lists for outbound.** Map the decision makers of your target accounts, find their emails as one list and keep only `found` rows for your opening email.
5. **Give your AI agent an email finder.** Add Unlimited Email Finder as a tool to the AI Agent; it looks up work emails itself when you ask for a contact.
6. **Route by confidence.** Send `found` rows with a high confidence straight to your sequence and hold `catch_all` rows for a softer step.
7. **Find emails for people your team already knows.** Sales reps paste names from calls and events; the workflow finds the emails and adds them to the CRM.
8. **Find emails for every new deal contact.** When a deal gets a new contact without an email, look it up and write it back.
9. **Enrich partner and investor lists.** Event and partner lists usually come with names and companies only. Find the emails as one list and keep the ones that were found.
10. **Find a new address when someone changed jobs.** A contact moved to a new company; look up the email at the new domain and update the CRM.

Want to check addresses you already have? [Unlimited Email Verifier](https://unlimitedemailverifier.com) verifies one email or a whole list, and its n8n node is `n8n-nodes-unlimitedemailverifier`.

## Templates

Ready-made workflows sit in [`templates/`](templates/). Import them with **Import from File** in the workflow menu.

| Template | What it does |
| --- | --- |
| [Fill in missing work emails in a Google Sheet every night with Unlimited Email Finder](templates/fill-in-missing-emails-in-a-google-sheet-with-unlimited-email-finder.json) | Rows with a name and a company domain but no email are looked up as one list, and email, status and confidence are written back. |
| [Find work emails for a CSV of names and companies with Unlimited Email Finder and save the file to Google Drive](templates/find-work-emails-for-a-csv-of-names-with-unlimited-email-finder.json) | Upload a CSV of names and companies and get the same file in Google Drive with the work emails added. |
| [Add a work email to new leads from your website with Unlimited Email Finder and send them to HubSpot](templates/add-a-work-email-to-new-leads-with-unlimited-email-finder.json) | A webhook takes a name and a company website, finds the work email, answers the caller and sends the lead to HubSpot. |
| [Chat with an AI agent that finds work emails with Unlimited Email Finder](templates/ai-agent-that-finds-work-emails-with-unlimited-email-finder.json) | Chat with an agent that finds work emails from a name and a company with Unlimited Email Finder tools. |

## Compatibility

Built with `@n8n/node-cli` as a strict community node with no runtime dependencies. Needs Node.js 20 or later on self-hosted n8n.

## Resources

- [Unlimited Email Finder](https://unlimitedemailfinder.com) and its [API docs](https://unlimitedemailfinder.com/docs)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)
- [Help and contact](https://unlimitedemailfinder.com/support)

## License

[MIT](LICENSE.md)
