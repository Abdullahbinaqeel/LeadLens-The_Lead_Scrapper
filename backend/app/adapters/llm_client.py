"""LLMClient for Groq's OpenAI-compatible API. Swap this file to change provider."""
import httpx

from ..config import Settings


class LLMUnavailable(Exception):
    pass


class LLMClient:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.model_id = settings.llm_model_id
        self.enabled = bool(settings.llm_api_key.get_secret_value())

    def complete_json(self, system: str, user: str, schema: dict) -> str:
        if not self.enabled:
            raise LLMUnavailable("no key")
        try:
            r = httpx.post(
                f"{self.settings.llm_base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.llm_api_key.get_secret_value()}"},
                json={"model": self.model_id, "temperature": 0, "max_completion_tokens": 2000,
                      "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                      "response_format": {"type": "json_schema",
                                          "json_schema": {"name": "findings", "strict": True, "schema": schema}}},
                timeout=self.settings.llm_timeout_s)
            if r.status_code == 400:
                return ""  # output did not match the schema: the caller may retry once
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"] or ""
        except (httpx.HTTPError, KeyError, IndexError, ValueError) as exc:
            raise LLMUnavailable(type(exc).__name__) from None
