"""ActVault Python SDK - zero-dependency client (standard library only, Python 3.8+).

Usage:
    from actvault import ActVaultClient
    vault = ActVaultClient(api_key=os.environ["ACTVAULT_API_KEY"])
    vault.log_event(agent_id="support-agent", input="...", output="...")
"""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional, Union

__version__ = "0.1.0"
DEFAULT_BASE_URL = "https://actvault-eu.fly.dev"


class ActVaultError(Exception):
    """Raised when the API returns an error or the request fails."""

    def __init__(self, message: str, status: Optional[int] = None, code: Optional[str] = None, body: Any = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.body = body


class ActVaultClient:
    def __init__(self, api_key: str, base_url: str = DEFAULT_BASE_URL, timeout: float = 30.0):
        if not api_key:
            raise ActVaultError("api_key is required")
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    # ---------- transport ----------
    def _request(self, method: str, path: str, body: Optional[dict] = None, query: Optional[dict] = None, raw: bool = False) -> Any:
        url = self.base_url + path
        if query:
            params = {k: v for k, v in query.items() if v is not None and v != ""}
            if params:
                url += "?" + urllib.parse.urlencode(params)
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Authorization", "Bearer " + self.api_key)
        req.add_header("Accept", "*/*" if raw else "application/json")
        req.add_header("User-Agent", "actvault-python/" + __version__)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                payload = resp.read()
                if raw:
                    return payload
                return json.loads(payload.decode("utf-8")) if payload else None
        except urllib.error.HTTPError as e:
            text = e.read().decode("utf-8", "replace")
            try:
                parsed = json.loads(text)
            except ValueError:
                parsed = {"message": text}
            raise ActVaultError(parsed.get("message") or ("HTTP %d" % e.code), status=e.code, code=parsed.get("error"), body=parsed) from None
        except urllib.error.URLError as e:
            raise ActVaultError("ActVault request failed: %s" % e.reason, code="network_error") from None

    # ---------- API ----------
    def log_event(self, agent_id: Optional[str] = None, event: Optional[dict] = None, **fields: Any) -> Dict[str, Any]:
        """Append an event. Pass fields as keywords or a dict via the event argument.

        Raises ActVaultError with status 429 / code 'quota_exceeded' when the monthly quota is used up.
        """
        payload = dict(event or {})
        payload.update(fields)
        if agent_id is not None:
            payload["agent_id"] = agent_id
        if not payload.get("agent_id"):
            raise ActVaultError("agent_id is required")
        return self._request("POST", "/v1/events", payload)

    def log_human_approval(self, agent_id: str, human_approver: str, decision: str = "approved",
                           related_event_id: Optional[str] = None, comment: Optional[str] = None,
                           risk_level: str = "high", **fields: Any) -> Dict[str, Any]:
        """Record a human approval / rejection / modification (EU AI Act Art. 14 human oversight)."""
        if not human_approver:
            raise ActVaultError("human_approver is required")
        metadata = {"decision": decision, "related_event_id": related_event_id, "oversight": "human-in-the-loop"}
        metadata.update(fields.pop("metadata", {}) or {})
        payload = dict(fields)
        payload.update({
            "agent_id": agent_id,
            "event_type": "human_approval",
            "human_approver": human_approver,
            "risk_level": risk_level,
            "ai_act_article": fields.get("ai_act_article", "Art. 14"),
            "metadata": metadata,
        })
        if "input" not in payload and related_event_id:
            payload["input"] = "Review of " + related_event_id
        if "output" not in payload and comment is not None:
            payload["output"] = comment
        return self._request("POST", "/v1/events", payload)

    def list_events(self, **filters: Any) -> Dict[str, Any]:
        """List events with optional filters (agent_id, risk_level, event_type, q, from, to, limit, offset, order)."""
        return self._request("GET", "/v1/events", query=filters)

    def verify_chain(self) -> Dict[str, Any]:
        """Verify sequence continuity, hash links and Ed25519 signatures."""
        return self._request("GET", "/v1/verify")

    def get_usage(self) -> Dict[str, Any]:
        """Monthly usage: plan, month_utc, events_used, events_limit, percent_used, retention_months."""
        return self._request("GET", "/v1/usage")

    def export_bundle(self, format: str = "zip", **filters: Any) -> Union[bytes, Dict[str, Any]]:
        """Download the signed evidence package (bytes for zip, dict for format='json')."""
        body = dict(filters)
        body["format"] = format
        return self._request("POST", "/v1/exports", body, raw=(format != "json"))


__all__ = ["ActVaultClient", "ActVaultError", "DEFAULT_BASE_URL"]
