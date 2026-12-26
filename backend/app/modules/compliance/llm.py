"""Optional LLM explanation helper (OpenRouter -> Gemini -> deterministic fallback).

Calls HTTP endpoints directly via ``httpx`` with zero heavy provider SDKs.
LLM output is strictly advisory: it explains triggered rules and matched policy
text, and never overrides deterministic money/duplicate rules.
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from typing import Any

import httpx

JSON_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class ReasoningResult:
    reasoning: str
    confidence_score: float
    llm_provider: str


def _get_timeout_seconds() -> float:
    raw = (os.getenv("LLM_TIMEOUT_SECONDS") or "15").strip()
    try:
        value = float(raw)
        return value if value > 0 else 15.0
    except ValueError:
        return 15.0


def _build_deterministic_reasoning(
    transaction_snapshot: dict[str, Any],
    triggered_rules: list[dict[str, Any]],
    policy_snippets: list[dict[str, str]],
) -> ReasoningResult:
    vendor = transaction_snapshot.get("vendor_name", "Unknown vendor")
    amount = transaction_snapshot.get("amount", "0.00")
    currency = transaction_snapshot.get("currency", "INR")

    if not triggered_rules:
        return ReasoningResult(
            reasoning=(
                f"No deterministic compliance rules triggered for {vendor} "
                f"({currency} {amount}). Eligible for automated approval."
            ),
            confidence_score=0.95,
            llm_provider="deterministic",
        )

    rule_lines = [
        f"{r['rule_code']} ({r['severity']}, {r['policy_citation']}): {r['reason']}"
        for r in triggered_rules
    ]
    sources = sorted(
        {s.get("citation", s.get("source", "policy")) for s in policy_snippets}
    )
    high_count = sum(1 for r in triggered_rules if r.get("severity") == "high")
    confidence = 0.92 if high_count > 0 else 0.85

    reasoning = (
        f"Flagged {vendor} ({currency} {amount}) for human review based on "
        f"{len(triggered_rules)} deterministic rule(s): "
        + " | ".join(rule_lines)
        + (f" Policy references: {', '.join(sources)}." if sources else "")
    )
    return ReasoningResult(
        reasoning=reasoning,
        confidence_score=confidence,
        llm_provider="deterministic",
    )


def _build_prompt(
    transaction_snapshot: dict[str, Any],
    triggered_rules: list[dict[str, Any]],
    policy_snippets: list[dict[str, str]],
) -> str:
    payload = {
        "transaction": transaction_snapshot,
        "triggered_rules": triggered_rules,
        "policy_snippets": policy_snippets[:4],
    }
    return (
        "You are a concise fintech compliance analyst assistant for LedgerGuard.\n"
        "Explain WHY the triggered deterministic rules flagged this transaction and "
        "cite the matched policy references. Do NOT dispute, dismiss, or override "
        "the deterministic rules.\n"
        'Respond ONLY with JSON: {"reasoning": "<2-3 concise sentences>", '
        '"confidence_score": <number between 0 and 1>}.\n\n'
        f"Context:\n{json.dumps(payload, default=str)}"
    )


def _parse_llm_json(raw_text: str, provider: str) -> ReasoningResult | None:
    text = raw_text.strip()
    if not text:
        return None
    fenced = JSON_FENCE_RE.search(text)
    if fenced:
        text = fenced.group(1).strip()

    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return None

    if not isinstance(parsed, dict):
        return None
    reasoning = parsed.get("reasoning")
    raw_conf = parsed.get("confidence_score")
    if not isinstance(reasoning, str) or not reasoning.strip():
        return None

    try:
        confidence = float(raw_conf)
    except (TypeError, ValueError):
        confidence = 0.8
    confidence = max(0.0, min(1.0, round(confidence, 2)))

    return ReasoningResult(
        reasoning=reasoning.strip(),
        confidence_score=confidence,
        llm_provider=provider,
    )


def _call_openrouter(prompt: str, timeout: float) -> ReasoningResult | None:
    api_key = (os.getenv("OPENROUTER_API_KEY") or "").strip()
    model = (os.getenv("OPENROUTER_MODEL") or "").strip()
    if not api_key or not model:
        return None

    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                "https://openrouter.ai/api/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": 0.1,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            content = data["choices"][0]["message"]["content"]
            if isinstance(content, str):
                return _parse_llm_json(content, "openrouter")
    except Exception:
        return None
    return None


def _call_gemini(prompt: str, timeout: float) -> ReasoningResult | None:
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    model = (os.getenv("GEMINI_MODEL") or "").strip()
    if not api_key or not model:
        return None

    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(
                url,
                headers={
                    "x-goog-api-key": api_key,
                    "Content-Type": "application/json",
                },
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"temperature": 0.1},
                },
            )
            resp.raise_for_status()
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            if isinstance(text, str):
                return _parse_llm_json(text, "gemini")
    except Exception:
        return None
    return None


def generate_compliance_reasoning(
    transaction_snapshot: dict[str, Any],
    triggered_rules: list[dict[str, Any]],
    policy_snippets: list[dict[str, str]],
) -> ReasoningResult:
    """Explain flagged risk using OpenRouter -> Gemini -> deterministic fallback."""
    if not triggered_rules:
        return _build_deterministic_reasoning(
            transaction_snapshot, triggered_rules, policy_snippets
        )

    prompt = _build_prompt(transaction_snapshot, triggered_rules, policy_snippets)
    timeout = _get_timeout_seconds()

    openrouter_result = _call_openrouter(prompt, timeout)
    if openrouter_result is not None:
        return openrouter_result

    gemini_result = _call_gemini(prompt, timeout)
    if gemini_result is not None:
        return gemini_result

    return _build_deterministic_reasoning(
        transaction_snapshot, triggered_rules, policy_snippets
    )
