# ActVault SDK

Official client libraries and tooling for **[ActVault](https://actvault-eu.fly.dev)** — a tamper-evident, cryptographically chained decision log for business AI agents, built for EU AI Act record-keeping.

- Service: <https://actvault-eu.fly.dev>
- API documentation (OpenAPI 3.1): <https://actvault-eu.fly.dev/docs> · <https://actvault-eu.fly.dev/openapi.json>
- MCP endpoint (Streamable HTTP): `https://actvault-eu.fly.dev/mcp`
- Hosted in the EU (Frankfurt, `fra`). Operated by REM Rein e.U.

> ActVault provides technical evidence infrastructure. It is not legal advice and does not by itself make a system compliant with the EU AI Act.

## What's in this repository

| Path | Description |
| --- | --- |
| [`js/`](js/) | Zero-dependency JavaScript/TypeScript-friendly ESM client for Node.js 18+ |
| [`python/`](python/) | Zero-dependency Python 3.8+ client (standard library only) |
| [`n8n/`](n8n/) | Importable n8n workflow that logs AI agent decisions to ActVault |
| [`verifier/`](verifier/) | Standalone offline verifier for exported evidence bundles |
| [`mcp/`](mcp/) | MCP Registry manifest (`server.json`) for the hosted ActVault MCP server |

## How the tamper-evident log works

1. **Content hashes.** Each event stores the SHA-256 hash of its input and output (`input_hash`, `output_hash`). With `redact_pii: true`, personal data such as e-mail addresses, IBANs, phone and card numbers is masked in the stored summaries; with `hash_only` storage the raw content is not kept at all.
2. **SHA-256 hash chain.** Every entry contains `prev_hash`, the `entry_hash` of the preceding entry (the first entry links to a genesis hash of 64 zeros). `entry_hash` is the SHA-256 of the canonical JSON of the entry's fixed field set, including `prev_hash`. Changing, deleting or reordering any entry breaks the chain from that point on.
3. **Ed25519 signatures.** Entries are digitally signed with the vault's Ed25519 key. The corresponding public key is included in every evidence export, so anyone can check the signatures without contacting ActVault.
4. **Server timestamp.** Each entry receives a UTC timestamp assigned by the server at write time.

`GET /v1/verify` re-computes the chain and signatures on the server and reports whether the log is intact.

## Offline verification

An evidence export (`POST /v1/exports`) is a ZIP containing the raw `events.jsonl` log, a printable HTML/PDF audit summary, the public key and the verifier. To check a bundle without network access:

```bash
unzip evidence.zip -d evidence
node verifier/verify-bundle.mjs evidence/bundle.json
# optionally pin the expected public key:
node verifier/verify-bundle.mjs evidence/bundle.json --pubkey evidence/vault-public.pem
```

Requires Node.js 18+. Exit code `0` means the bundle is intact, `1` means tampering or errors were detected, `2` means a usage error.

## Quickstart

Create a free account at <https://actvault-eu.fly.dev> to get an API key (`av_...`) and keep it in an environment variable:

```bash
export ACTVAULT_API_KEY="av_..."
```

### JavaScript (Node.js 18+)

```js
import { ActVaultClient } from './js/actvault.mjs';

const vault = new ActVaultClient({ apiKey: process.env.ACTVAULT_API_KEY });

const ev = await vault.logEvent({
  agent_id: 'hr-cv-prescreen-agent',
  event_type: 'decision',
  risk_level: 'high',
  ai_act_article: 'Art. 12',
  input: 'CV of applicant ...',
  output: 'Pre-screen: invite to interview, human review required',
  redact_pii: true,
});

await vault.logHumanApproval({
  agent_id: 'hr-cv-prescreen-agent',
  human_approver: 'K. Berger (HR Lead)',
  decision: 'approved',
  related_event_id: ev.id,
});

console.log(await vault.verifyChain());
```

See [`js/README.md`](js/README.md) for all methods.

### Python (3.8+)

```python
import os
from actvault import ActVaultClient  # python/actvault.py

vault = ActVaultClient(api_key=os.environ["ACTVAULT_API_KEY"])

ev = vault.log_event(
    agent_id="hr-cv-prescreen-agent",
    event_type="decision",
    risk_level="high",
    ai_act_article="Art. 12",
    input="CV of applicant ...",
    output="Pre-screen: invite to interview, human review required",
    redact_pii=True,
)
vault.log_human_approval(agent_id="hr-cv-prescreen-agent", human_approver="K. Berger (HR Lead)",
                         decision="approved", related_event_id=ev["id"])
print(vault.verify_chain()["valid"])
```

See [`python/README.md`](python/README.md) for all methods.

### REST (curl)

```bash
curl -X POST https://actvault-eu.fly.dev/v1/events \
  -H "Authorization: Bearer $ACTVAULT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"agent_id":"support-agent","event_type":"decision","input":"...","output":"...","redact_pii":true}'

curl https://actvault-eu.fly.dev/v1/verify -H "Authorization: Bearer $ACTVAULT_API_KEY"
```

### n8n

In n8n choose **Import from File** and select [`n8n/actvault-audit-workflow.json`](n8n/actvault-audit-workflow.json). Add your ActVault API key as a Bearer credential on the HTTP Request node (or set it via the workflow's credential), then connect your AI agent node's output.

### MCP (Claude, Cursor and other MCP clients)

Add the remote server with your API key as a Bearer token:

```json
{
  "mcpServers": {
    "actvault": {
      "url": "https://actvault-eu.fly.dev/mcp",
      "headers": { "Authorization": "Bearer av_..." }
    }
  }
}
```

Tools exposed: `log_decision`, `log_human_approval`, `verify_chain`, `export_evidence_summary`. The registry manifest is in [`mcp/server.json`](mcp/server.json).

## Security

Never commit API keys. If you believe you found a security issue, contact the operator via the details in the [Impressum](https://actvault-eu.fly.dev/legal/impressum).

## License

[MIT](LICENSE) © 2026 REM Rein e.U.
