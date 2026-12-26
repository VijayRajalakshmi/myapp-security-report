"""Runs one analysis stage for one APK."""

import hashlib
from pathlib import Path

from apk_analyzer.models import AnalyzerRequest, AnalyzerResult, FailedResult, NotImplementedResult

PLANNED_PHASE = {"static": 4, "dynamic": 5}


def sha256_of(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def analyze(request: AnalyzerRequest) -> AnalyzerResult:
    """Check that the file is the one that was submitted, then run the stage.

    No stage is built yet, so this never returns findings.
    """
    try:
        actual = sha256_of(Path(request.apk_path))
    except OSError as error:
        return FailedResult(
            scan_id=request.scan_id,
            stage=request.stage,
            error_code="file_unreadable",
            message=f"The APK could not be read: {error.strerror or 'unknown error'}",
        )
    if actual != request.sha256:
        return FailedResult(
            scan_id=request.scan_id,
            stage=request.stage,
            error_code="hash_mismatch",
            message="The APK does not match the SHA-256 recorded at upload.",
        )
    return NotImplementedResult(
        scan_id=request.scan_id,
        stage=request.stage,
        message=f"{request.stage.capitalize()} analysis is planned for Phase {PLANNED_PHASE[request.stage]}. "
        "The APK was not analyzed.",
    )
