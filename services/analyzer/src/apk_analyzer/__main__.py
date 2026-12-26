"""Reads one JSON request on stdin and writes one JSON result on stdout.

Exit codes: 0 a result was written (whatever its outcome), 2 the request was invalid.
"""

import sys

from pydantic import ValidationError

from apk_analyzer.analysis import analyze
from apk_analyzer.models import AnalyzerRequest


def main() -> int:
    try:
        request = AnalyzerRequest.model_validate_json(sys.stdin.buffer.read())
    except ValidationError as error:
        # Leave out the input, which may hold paths or other private values.
        print(error.json(include_input=False, include_url=False), file=sys.stderr)
        return 2
    sys.stdout.write(analyze(request).model_dump_json(by_alias=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
