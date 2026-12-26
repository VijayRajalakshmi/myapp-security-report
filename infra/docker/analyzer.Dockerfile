# Analyzer sandbox image. Phase 4 adds the analysis tools; Phase 7 pins digests.
FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml ./
COPY src src
RUN pip install --no-cache-dir . && useradd --uid 10001 --no-create-home analyzer
USER 10001
ENV PYTHONDONTWRITEBYTECODE=1
ENTRYPOINT ["python", "-m", "apk_analyzer"]
