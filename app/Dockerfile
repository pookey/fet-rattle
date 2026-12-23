# syntax=docker/dockerfile:1
# The FET web app: the API, the worker and the FET 7.14.1 command-line engine (fet-cl), in one image. The engine is there three
# times, for the user to choose from (app/src/engine/engines.ts): as published, with speed patches, and with another search. A fourth,
# whose search is written in Rattle, is only offered when turned on.
# Build from the repository's root folder:  docker build -f app/Dockerfile .   (compose.yaml does this for you)
# Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.

ARG FET_VERSION=7.14.1
ARG FET_SHA256=ba975310693007d1b3f5d4e8a559c0c7938193509cdbe13acc04fd416f1053b7

# ---- FET's source, checked against its known hash
FROM ubuntu:26.04 AS fet-source
ARG FET_VERSION
ARG FET_SHA256
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
# A release moves to download/old/ when the next one comes out, so both places are tried; the hash decides either way.
RUN (curl -fsSL -o /fet.tar.xz "https://lalescu.ro/liviu/fet/download/fet-${FET_VERSION}.tar.xz" \
     || curl -fsSL -o /fet.tar.xz "https://lalescu.ro/liviu/fet/download/old/fet-${FET_VERSION}.tar.xz") \
 && echo "${FET_SHA256}  /fet.tar.xz" | sha256sum -c - \
 && mkdir /fet && tar -xJf /fet.tar.xz -C /fet --strip-components=1 && rm /fet.tar.xz

# ---- the unmodified command-line program with FET's own build options: the app's "Original FET", and the reference for tests
FROM ubuntu:26.04 AS engine-build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake ninja-build qt6-base-dev && rm -rf /var/lib/apt/lists/*
COPY --from=fet-source /fet /fet
RUN cmake -G Ninja -S /fet -B /b -DCOMMAND_LINE_ONLY=ON -DCMAKE_BUILD_TYPE=Release \
 && cmake --build /b --parallel \
 && find /b -name fet-cl -type f -exec cp {} /fet-cl \;

# ---- FET's translations, for the language of the files it writes (--language). fet-cl looks for them in ../share/fet/translations
# beside itself (src/cl/fetcl.cpp, setLanguage).
FROM ubuntu:26.04 AS translations
RUN apt-get update && apt-get install -y --no-install-recommends qt6-l10n-tools && rm -rf /var/lib/apt/lists/*
COPY --from=fet-source /fet/translations /src
RUN mkdir /qm && for f in /src/fet_*.ts; do /usr/lib/qt6/bin/lrelease -silent "$f" -qm "/qm/$(basename "$f" .ts).qm"; done && ls /qm | wc -l

# ---- the two faster engines, built with Clang guided by a profile of real runs. They train here, so the profile suits this
# processor. fet-cl, the app's default, has the speed patches of patches/fet-7.14.1: the same results as the original, about 2.4
# times as fast (oracle/bench/RESULTS.md). fet-cl-search also has patches/fet-7.14.1-search: other results, faster still
# (docs/status/fet-search.md).
FROM ubuntu:26.04 AS engine-fast
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake ninja-build qt6-base-dev clang libclang-rt-dev lld llvm && rm -rf /var/lib/apt/lists/*
COPY oracle/bench/build.sh /src/oracle/bench/
COPY --from=fet-source /fet /src/upstream/fet-7.14.1
COPY patches/fet-7.14.1 /src/patches/fet-7.14.1
RUN sh /src/oracle/bench/build.sh patched-clang-pgo-lto && cp /src/oracle/work/bench/bin/patched-clang-pgo-lto/fet-cl /fet-cl && rm -rf /tmp/*
COPY patches/fet-7.14.1-search /src/patches/fet-7.14.1-search
RUN sh /src/oracle/bench/build.sh search-clang-pgo-lto && cp /src/oracle/work/bench/bin/search-clang-pgo-lto/fet-cl /fet-cl-search && rm -rf /tmp/*

# ---- FET's program with the search left to the port in Rattle, which is a program of its own (oracle/engine/README.md). That one is in the
# repository, compiled and proved, since its compiler takes four to six hours to build. It only runs on x86-64.
FROM engine-build AS engine-rattle
RUN apt-get install -y --no-install-recommends python3 xz-utils || (apt-get update && apt-get install -y --no-install-recommends python3 xz-utils)
COPY oracle/trial/trial.inc /oracle/trial/
COPY oracle/engine /oracle/engine
RUN python3 /oracle/engine/patch.py /fet/src && cmake --build /b --parallel \
 && find /b -name fet-cl -type f -exec cp {} /fet-cl-rattle \; \
 && xz -dc /oracle/engine/fet-rattle-search.xz > /fet-rattle-search && cd / && sha256sum -c /oracle/engine/SHA256SUMS && chmod 755 /fet-rattle-search

# ---- for tests only: the original engine with a small main() that reads and writes .fet files (tools/schema/reference)
FROM engine-build AS readwrite-build
COPY tools/schema/reference/driver.cpp /fet/src/cl/driver.cpp
RUN sed -i 's/^int main(int argc/int fet_cl_main(int argc/' /fet/src/cl/fetcl.cpp \
 && sed -i 's/    fetcl.cpp fetcl.h/    fetcl.cpp fetcl.h driver.cpp/' /fet/src/cl/CMakeLists.txt \
 && cmake -G Ninja -S /fet -B /b2 -DCOMMAND_LINE_ONLY=ON -DCMAKE_BUILD_TYPE=Release \
 && cmake --build /b2 --parallel \
 && find /b2 -name fet-cl -type f -exec cp {} /fet-readwrite \;

FROM ubuntu:26.04 AS readwrite
RUN apt-get update && apt-get install -y --no-install-recommends libqt6core6t64 && rm -rf /var/lib/apt/lists/*
COPY --from=readwrite-build /fet-readwrite /usr/local/bin/fet-readwrite
COPY --from=engine-build /fet-cl /usr/local/bin/fet-cl
ENTRYPOINT ["fet-readwrite"]

# ---- the app: interface, API and worker
FROM ubuntu:26.04 AS app-build
RUN apt-get update && apt-get install -y --no-install-recommends nodejs npm python3 build-essential ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src/app
COPY app/package.json app/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tools/schema/schema.json tools/schema/reading.json /src/tools/schema/
COPY app/ ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- the check for impossible timetables: a Python program on the OR-Tools solver (oracle/cpsat/why.py), beside FET
FROM ubuntu:26.04 AS check-build
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
COPY oracle/cpsat/requirements.txt /
RUN python3 -m venv --without-pip /opt/fet/check/venv && python3 -m venv /pip \
 && /pip/bin/pip --python /opt/fet/check/venv/bin/python install --no-cache-dir --only-binary :all: --require-hashes -r /requirements.txt
COPY tools/schema/model.py tools/schema/schema.json tools/schema/reading.json /opt/fet/check/tools/schema/
COPY oracle/cpsat/problem.py oracle/cpsat/solve.py oracle/cpsat/explain.py oracle/cpsat/why.py /opt/fet/check/oracle/cpsat/
# Compiled here, since the app's user can't write there. The first run shows that the solver loads.
RUN python3 -m compileall -q /opt/fet/check/tools /opt/fet/check/oracle && /opt/fet/check/venv/bin/python /opt/fet/check/oracle/cpsat/why.py --help >/dev/null

FROM ubuntu:26.04 AS app
RUN apt-get update && apt-get install -y --no-install-recommends nodejs python3 libqt6core6t64 tini ca-certificates && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 fet && mkdir -p /data && chown fet:fet /data
COPY --from=engine-fast /fet-cl /fet-cl-search /usr/local/bin/
COPY --from=engine-build /fet-cl /usr/local/bin/fet-cl-original
COPY --from=engine-rattle /fet-cl-rattle /fet-rattle-search /usr/local/bin/
COPY --from=translations /qm /usr/local/share/fet/translations
COPY --from=fet-source /fet/examples /opt/fet/examples
COPY --from=fet-source /fet/COPYING /opt/fet/COPYING
COPY patches /opt/fet/patches
COPY --from=check-build /opt/fet/check /opt/fet/check
WORKDIR /app
COPY --from=app-build /src/app/node_modules ./node_modules
COPY --from=app-build /src/app/dist ./dist
COPY --from=app-build /src/app/drizzle ./drizzle
COPY --from=app-build /src/app/package.json ./
ENV NODE_ENV=production LANG=C.UTF-8 PORT=8080 FET_DB=/data/fet.db FET_EXAMPLES=/opt/fet/examples FET_CL=/usr/local/bin/fet-cl \
    FET_CHECK="/opt/fet/check/venv/bin/python /opt/fet/check/oracle/cpsat/why.py"
USER fet
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server/main.js"]
