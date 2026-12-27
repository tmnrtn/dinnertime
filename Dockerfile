FROM python:3.15-alpine
LABEL org.opencontainers.image.source=https://github.com/tmnrtn/dinnertime org.opencontainers.image.licenses=AGPL-3.0-only
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py accounts.py ai.py ./
COPY site ./site
# Not root: it only needs to write to /data, which has to belong to this user if it's a folder on the host
RUN adduser -D -H -u 10001 dinnertime && install -d -o dinnertime /data
USER dinnertime
ARG VERSION=dev
ENV PYTHONUNBUFFERED=1 DINNERTIME_VERSION=$VERSION
EXPOSE 8102
CMD ["python", "app.py"]
