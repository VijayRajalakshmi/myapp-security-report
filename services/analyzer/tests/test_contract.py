"""Checks the Python models against the JSON Schema generated from the TypeScript contract."""

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel

from apk_analyzer.models import CONTRACT_VERSION, AnalyzerRequest, FailedResult, NotImplementedResult

CONTRACT_PATH = Path(__file__).parents[3] / "packages/shared/schema/analyzer-contract.json"
CONTRACT: dict[str, Any] = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))


def variant(outcome: str) -> dict[str, Any]:
    options: list[dict[str, Any]] = CONTRACT["result"]["oneOf"]
    return next(option for option in options if option["properties"]["outcome"]["const"] == outcome)


def test_version_matches() -> None:
    assert CONTRACT["contractVersion"] == CONTRACT_VERSION


@pytest.mark.parametrize(
    ("model", "expected"),
    [
        (AnalyzerRequest, CONTRACT["request"]),
        (NotImplementedResult, variant("not_implemented")),
        (FailedResult, variant("failed")),
    ],
)
def test_fields_and_choices_match(model: type[BaseModel], expected: dict[str, Any]) -> None:
    actual = model.model_json_schema(by_alias=True)["properties"]
    assert set(actual) == set(expected["properties"])
    for name, schema in expected["properties"].items():
        if "enum" in schema:
            assert set(actual[name]["enum"]) == set(schema["enum"]), name
