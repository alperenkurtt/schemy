"""Shared test helpers: a scripted fake LLM (no network, no API key, no cost)."""

import json
from typing import Any

from openai.types.chat import ChatCompletion


def tool_call(name: str, **args: Any) -> dict[str, Any]:
    return {"name": name, "args": args}


class FakeClient:
    """Mimics `OpenAI().chat.completions.create`, replying with scripted tool calls."""

    def __init__(self, script: list[list[dict[str, Any]] | str]) -> None:
        self.script = script
        self.requests: list[dict[str, Any]] = []
        self.chat = self
        self.completions = self

    def create(self, **kwargs: Any) -> ChatCompletion:
        # Snapshot the messages: the agent keeps appending to the same list.
        self.requests.append({**kwargs, "messages": list(kwargs["messages"])})
        step = self.script[len(self.requests) - 1]
        message: dict[str, Any] = {"role": "assistant", "content": None}
        if isinstance(step, str):
            message["content"] = step
        else:
            message["tool_calls"] = [
                {
                    "id": f"call_{len(self.requests)}_{i}",
                    "type": "function",
                    "function": {"name": c["name"], "arguments": json.dumps(c["args"])},
                }
                for i, c in enumerate(step)
            ]
        return ChatCompletion.model_validate(
            {
                "id": "fake",
                "object": "chat.completion",
                "created": 0,
                "model": "fake",
                "choices": [{"index": 0, "finish_reason": "tool_calls", "message": message}],
                "usage": {
                    "prompt_tokens": 100,
                    "completion_tokens": 10,
                    "total_tokens": 110,
                    "cost": 0.001,
                },
            }
        )
