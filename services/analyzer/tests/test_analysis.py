import hashlib
import json
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

import pytest

from apk_analyzer.analysis import analyze
from apk_analyzer.models import AnalyzerRequest, FailedResult, NotImplementedResult, Stage

CONTENT = b"placeholder bytes, not an APK"


@pytest.fixture
def sample(tmp_path: Path) -> Path:
    path = tmp_path / "sample.bin"
    path.write_bytes(CONTENT)
    return path


def request_for(path: Path, stage: Stage = "static", sha256: str | None = None) -> AnalyzerRequest:
    return AnalyzerRequest(
        scan_id=uuid4(),
        stage=stage,
        sha256=sha256 or hashlib.sha256(CONTENT).hexdigest(),
        apk_path=str(path),
    )


@pytest.mark.parametrize("stage", ["static", "dynamic"])
def test_unbuilt_stage_says_so_and_has_no_findings(sample: Path, stage: Stage) -> None:
    result = analyze(request_for(sample, stage))
    assert isinstance(result, NotImplementedResult)
    assert "findings" not in result.model_dump(by_alias=True)


def test_changed_file_is_rejected(sample: Path) -> None:
    result = analyze(request_for(sample, sha256="0" * 64))
    assert isinstance(result, FailedResult)
    assert result.error_code == "hash_mismatch"


def test_missing_file_is_reported(tmp_path: Path) -> None:
    result = analyze(request_for(tmp_path / "missing.apk"))
    assert isinstance(result, FailedResult)
    assert result.error_code == "file_unreadable"


def test_command_rejects_invalid_request_without_echoing_it() -> None:
    process = subprocess.run(
        [sys.executable, "-m", "apk_analyzer"],
        input=json.dumps({"apkPath": "private-value"}).encode(),
        capture_output=True,
        timeout=30,
        check=False,
    )
    assert process.returncode == 2
    assert process.stdout == b""
    assert b"private-value" not in process.stderr
