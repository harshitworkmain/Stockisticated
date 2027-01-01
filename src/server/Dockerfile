FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml ./
COPY stockisticated ./stockisticated
COPY migrations ./migrations
RUN pip install --no-cache-dir -e .
USER nobody
EXPOSE 8000
CMD ["uvicorn", "stockisticated.api:app", "--host", "0.0.0.0", "--port", "8000"]
