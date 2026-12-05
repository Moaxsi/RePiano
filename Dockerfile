FROM node:24-bookworm AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM eclipse-temurin:21-jdk-noble AS backend
WORKDIR /build
COPY .mvn/ .mvn/
COPY mvnw pom.xml ./
COPY src/ src/
COPY scripts/audio/ scripts/audio/
COPY --from=frontend /build/src/main/resources/static/ src/main/resources/static/
RUN ./mvnw --batch-mode -DskipTests package

FROM eclipse-temurin:21-jre-noble
ARG INSTALL_AUDIO=false
RUN if [ "$INSTALL_AUDIO" = true ]; then \
      apt-get update \
      && apt-get install -y --no-install-recommends libsndfile1 python3.12-venv \
      && rm -rf /var/lib/apt/lists/*; \
    fi

WORKDIR /app
ENV HF_HOME=/app/.cache/huggingface \
    PIP_NO_CACHE_DIR=1 \
    SPRING_PROFILES_ACTIVE=supabase \
    SERVER_ADDRESS=0.0.0.0 \
    REPIANO_LOCAL_AUDIO=false

RUN useradd --create-home --shell /usr/sbin/nologin repiano \
    && chown repiano:repiano /app
USER repiano
COPY --chown=repiano:repiano scripts/audio/ scripts/audio/
RUN if [ "$INSTALL_AUDIO" = true ]; then ./scripts/audio/preparar.sh; fi
COPY --from=backend /build/target/repiano-0.0.1-SNAPSHOT.jar repiano.jar

CMD ["sh", "-c", "exec java -jar repiano.jar --server.port=${PORT:-8080}"]
