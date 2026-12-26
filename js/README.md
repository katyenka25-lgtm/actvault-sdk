# ActVault JavaScript SDK

Zero-dependency ESM client for Node.js 18+ (uses the built-in `fetch`).

## Install

Copy `js/actvault.mjs` into your project (npm publication is planned).

## Usage

```js
import { ActVaultClient, ActVaultError } from './actvault.mjs';

const vault = new ActVaultClient({
  apiKey: process.env.ACTVAULT_API_KEY,
  baseUrl: 'https://actvault-eu.fly.dev', // default
});

// 1. Log an AI decision
const ev = await vault.logEvent({
  agent_id: 'hr-cv-prescreen-agent',
  event_type: 'decision',
  risk_level: 'high',
  ai_act_article: 'Art. 12',
  input: 'CV of applicant ...',
  output: 'Pre-screen: invite to interview, human review required',
  redact_pii: true,
});
console.log(ev.seq, ev.entry_hash);

// 2. Log a human approval (Art. 14)
await vault.logHumanApproval({ agent_id: 'hr-cv-prescreen-agent', human_approver: 'K. Berger (HR Lead)', decision: 'approved', related_event_id: ev.id });

// 3. Verify the chain
const v = await vault.verifyChain();
console.log(v.valid, v.checked_events);

// 4. Monthly quota
console.log(await vault.getUsage());

// 5. Evidence export (ZIP bytes)
import { writeFile } from 'node:fs/promises';
await writeFile('evidence.zip', await vault.exportBundle({ lang: 'en' }));
```

## Errors

Failed requests throw `ActVaultError` with `status` (HTTP status), `code` (e.g. `quota_exceeded`, `unauthorized`, `validation_error`) and `body`.
When the monthly quota is exhausted, `logEvent` fails with HTTP 429 and `code === 'quota_exceeded'`.

## Methods

| Method | Endpoint |
| --- | --- |
| `logEvent(event)` | `POST /v1/events` |
| `logHumanApproval({ agent_id, human_approver, ... })` | `POST /v1/events` |
| `listEvents(filters)` | `GET /v1/events` |
| `verifyChain()` | `GET /v1/verify` |
| `getUsage()` | `GET /v1/usage` |
| `exportBundle({ format, lang, agent_id, from, to })` | `POST /v1/exports` |
