"""Python side of the worker/analyzer contract.

The source of truth is packages/shared/src/job.ts.
tests/test_contract.py checks that this file agrees with it.
"""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

CONTRACT_VERSION = 1

Stage = Literal["static", "dynamic"]
Text2k = Annotated[str, Field(min_length=1, max_length=2048)]


class Message(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True, frozen=True)

    contract_version: Annotated[Literal[1], Field(alias="contractVersion")] = 1
    scan_id: Annotated[UUID, Field(alias="scanId")]
    stage: Stage


class AnalyzerRequest(Message):
    sha256: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    apk_path: Annotated[str, Field(alias="apkPath", min_length=1, max_length=4096)]


class NotImplementedResult(Message):
    outcome: Literal["not_implemented"] = "not_implemented"
    message: Text2k


class FailedResult(Message):
    outcome: Literal["failed"] = "failed"
    error_code: Annotated[
        Literal["hash_mismatch", "file_unreadable", "tool_error"],
        Field(alias="errorCode"),
    ]
    message: Text2k


# The completed result and findings are added with the first real analysis in Phase 4.
AnalyzerResult = NotImplementedResult | FailedResult
