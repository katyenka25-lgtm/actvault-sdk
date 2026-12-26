# ActVault Python SDK

Zero-dependency Python 3.8+ client using only the standard library (`urllib.request`).

## Install

Copy `python/actvault.py` into your project, or install from this folder with `pip install ./python` (PyPI publication is planned).

## Usage

```python
import os
from actvault import ActVaultClient, ActVaultError

vault = ActVaultClient(api_key=os.environ["ACTVAULT_API_KEY"], base_url="https://actvault-eu.fly.dev")

# 1. Log an AI decision
ev = vault.log_event(
    agent_id="hr-cv-prescreen-agent",
    event_type="decision",
    risk_level="high",
    ai_act_article="Art. 12",
    input="CV of applicant ...",
    output="Pre-screen: invite to interview, human review required",
    redact_pii=True,
)
print(ev["seq"], ev["entry_hash"])

# 2. Log a human approval (Art. 14)
vault.log_human_approval(agent_id="hr-cv-prescreen-agent", human_approver="K. Berger (HR Lead)",
                         decision="approved", related_event_id=ev["id"])

# 3. Verify the chain
print(vault.verify_chain()["valid"])

# 4. Monthly quota
print(vault.get_usage())

# 5. Evidence export (ZIP bytes)
with open("evidence.zip", "wb") as f:
    f.write(vault.export_bundle(lang="en"))
```

## Errors

Failures raise `ActVaultError` with `.status`, `.code` (e.g. `quota_exceeded`) and `.body`.
When the monthly quota is exhausted, `log_event` raises with `status == 429` and `code == 'quota_exceeded'`.

## Methods

| Method | Endpoint |
| --- | --- |
| `log_event(agent_id=..., **fields)` | `POST /v1/events` |
| `log_human_approval(agent_id, human_approver, ...)` | `POST /v1/events` |
| `list_events(**filters)` | `GET /v1/events` |
| `verify_chain()` | `GET /v1/verify` |
| `get_usage()` | `GET /v1/usage` |
| `export_bundle(format='zip', **filters)` | `POST /v1/exports` |
