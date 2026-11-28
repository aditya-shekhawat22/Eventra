# PostgreSQL 16 + pgvector + PostGIS. Base image is published for linux/amd64 and linux/arm64.
FROM pgvector/pgvector:0.8.0-pg16
RUN apt-get update \
 && apt-get install -y --no-install-recommends --only-upgrade postgresql-16 \
 && apt-get install -y --no-install-recommends postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
 && apt-get clean && rm -rf /var/lib/apt/lists/*
COPY init.sql /docker-entrypoint-initdb.d/00-extensions.sql
