FROM docker.io/oven/bun:1 AS bunbin

FROM docker.io/oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN mkdir -p src/generated server/generated
RUN bun run build
RUN mkdir -p /app/generated-seed && cp -a src/generated/. /app/generated-seed/
RUN mkdir -p /app/media-seed && cp -a /app/public/media/. /app/media-seed/
RUN cd packages/admin && bun install --frozen-lockfile && bun run build
RUN cd worker && bun install --frozen-lockfile --production

FROM docker.io/library/debian:13-slim AS sysdeps
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg sox libsox-fmt-all icecast2 liquidsoap curl bash coreutils ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /libs && for b in /usr/bin/bash /usr/bin/curl /usr/bin/cp /usr/bin/mv /usr/bin/rm /usr/bin/ffmpeg /usr/bin/sox /usr/bin/icecast2 /usr/bin/liquidsoap; do ldd "$b" 2>/dev/null | awk '/=> \// {print $3}'; ldd "$b" 2>/dev/null | awk '/^\// {print $1}'; done > /tmp/libs.txt \
 && find /usr/lib/x86_64-linux-gnu/ocaml \( -name '*.so' -o -name '*.cmxs' \) -exec ldd {} + 2>/dev/null | awk '/=> \// {print $3}' >> /tmp/libs.txt \
 && find /usr/lib/x86_64-linux-gnu/sox /usr/lib/sox \( -name '*.so' \) -exec ldd {} + 2>/dev/null | awk '/=> \// {print $3}' >> /tmp/libs.txt \
 && sort -u /tmp/libs.txt | while read -r lib; do realdir=$(readlink -f "$(dirname "$lib")"); dest="/libs$realdir/$(basename "$lib")"; mkdir -p "$(dirname "$dest")"; cp -aL "$lib" "$dest" 2>/dev/null || true; done \
 && for dir in /usr/lib/x86_64-linux-gnu/sox /usr/lib/sox; do if [ -d "$dir" ]; then mkdir -p "/libs$dir"; cp -aL "$dir"/. "/libs$dir"/; fi; done

FROM docker.io/library/python:3.14-slim-trixie AS venv
RUN python3 -m pip install --no-cache-dir --upgrade pip setuptools wheel \
 && python3 -m venv /opt/radio-venv \
 && /opt/radio-venv/bin/pip install --no-cache-dir --upgrade pip setuptools wheel essentia pillow pysstv
RUN mkdir -p /libs && for b in /usr/local/bin/python3.14; do ldd "$b" 2>/dev/null | awk '/=> \// {print $3}'; ldd "$b" 2>/dev/null | awk '/^\// {print $1}'; done > /tmp/libs.txt \
 && find /opt/radio-venv -name '*.so' -exec ldd {} + 2>/dev/null | awk '/=> \// {print $3}' >> /tmp/libs.txt \
 && sort -u /tmp/libs.txt | while read -r lib; do realdir=$(readlink -f "$(dirname "$lib")"); dest="/libs$realdir/$(basename "$lib")"; mkdir -p "$(dirname "$dest")"; cp -aL "$lib" "$dest" 2>/dev/null || true; done

FROM gcr.io/distroless/cc-debian13:nonroot

COPY --from=sysdeps /libs/ /
COPY --from=venv /libs/ /
COPY --from=sysdeps /usr/bin/bash /usr/bin/bash
COPY --from=sysdeps /usr/bin/bash /bin/sh
COPY --from=sysdeps /usr/bin/curl /usr/bin/curl
COPY --from=sysdeps /usr/bin/cp /usr/bin/cp
COPY --from=sysdeps /usr/bin/mv /usr/bin/mv
COPY --from=sysdeps /usr/bin/rm /usr/bin/rm
COPY --from=sysdeps /usr/bin/ffmpeg /usr/bin/ffmpeg
COPY --from=sysdeps /usr/bin/sox /usr/bin/sox
COPY --from=sysdeps /usr/bin/icecast2 /usr/bin/icecast
COPY --from=sysdeps /usr/bin/liquidsoap /usr/bin/liquidsoap
COPY --from=sysdeps /usr/share/icecast2 /usr/share/icecast2
COPY --from=sysdeps /etc/icecast2 /etc/icecast2
COPY --from=sysdeps /usr/share/liquidsoap-lang /usr/share/liquidsoap-lang
COPY --from=sysdeps /usr/lib/x86_64-linux-gnu/ocaml /usr/lib/x86_64-linux-gnu/ocaml
COPY --from=bunbin /usr/local/bin/bun /usr/local/bin/bun
COPY --from=venv /usr/local/bin/python3.14 /usr/local/bin/python3.14
COPY --from=venv /usr/local/bin/python3 /usr/local/bin/python3
COPY --from=venv /usr/local/bin/python /usr/local/bin/python
COPY --from=venv /usr/local/lib/python3.14 /usr/local/lib/python3.14
COPY --from=venv /opt/radio-venv /opt/radio-venv

COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/dist /app/dist
COPY --from=build /app/server /app/server
COPY --from=build /app/shared /app/shared
COPY --from=build /app/src /app/src
COPY --from=build /app/worker /app/worker
COPY --from=build /app/packages/admin/dist /app/packages/admin/dist
COPY --from=build /app/radio /app/radio
COPY --from=build /app/scripts /app/scripts
COPY --from=build /app/content /app/content
COPY --from=build /app/content /app/content-seed
COPY --from=build /app/public /app/public
COPY --from=build /app/generated-seed /app/generated-seed
COPY --from=build /app/media-seed /app/media-seed
COPY --from=build /app/package.json /app/package.json

WORKDIR /app

ENV PATH=/usr/local/bin:/usr/bin:/bin \
    NODE_ENV=production \
    HOME=/data \
    DB_PATH=/data/db/app.db \
    CONTENT_SEED_ROOT=/app/content-seed \
    RADIO_ESSENTIA_PYTHON=/opt/radio-venv/bin/python

USER 1000:100
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/bun", "/app/server/container-entrypoint.ts"]
CMD ["web"]
