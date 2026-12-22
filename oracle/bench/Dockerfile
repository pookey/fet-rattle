# The toolchain for building and timing fet-cl. The same Ubuntu, compiler and Qt as the engine in app/Dockerfile.
# CA_BUNDLE: only for a machine behind an HTTPS proxy with its own certificate: pass the file as a build secret "ca".
FROM ubuntu:26.04
RUN --mount=type=secret,mode=0444,id=ca,target=/run/ca.crt \
    if [ -s /run/ca.crt ]; then \
      sed -i 's#http://#https://#' /etc/apt/sources.list.d/*.sources; \
      printf 'Acquire::https::Proxy "%s";\nAcquire::https::CAInfo "/run/ca.crt";\n' "$HTTPS_PROXY" > /etc/apt/apt.conf.d/99proxy; \
    fi; \
    apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake ninja-build qt6-base-dev clang libclang-rt-dev lld llvm python3 linux-perf \
      libjemalloc2 libmimalloc3 libtcmalloc-minimal4t64 \
    && rm -rf /var/lib/apt/lists/* /etc/apt/apt.conf.d/99proxy
