# FET 7.14.0 with the trial's output, on glibc. From the top folder:
#   docker build --build-context trial=oracle/trial -f oracle/trial/Dockerfile -t fet-trial upstream/fet-7.14.0
FROM ubuntu:26.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends g++ cmake ninja-build python3 qt6-base-dev
ARG TARGETARCH
# `cut` leaves out the constraints that the trial doesn't port, for a fair comparison of speed.
ARG EXTENT=
COPY . /fet
COPY --from=trial trial.inc patch.py /trial/
RUN --mount=type=cache,id=trial-$TARGETARCH$EXTENT,target=/b \
    cp /trial/trial.inc /fet/src/cl/ && python3 /trial/patch.py /fet/src $EXTENT \
 && cmake -G Ninja -S /fet -B /b -DCOMMAND_LINE_ONLY=ON && cmake --build /b --parallel 2 \
 && mkdir /out && find /b -name fet-cl -type f -exec cp {} /out/ \; \
 && ldd /out/fet-cl | awk '/=>/ {print $3} /ld-linux/ {print $1}' | xargs -I{} cp -L {} /out/
FROM ubuntu:26.04
COPY --from=build /out /opt/trial
ENV LD_LIBRARY_PATH=/opt/trial
ENTRYPOINT ["/opt/trial/fet-cl"]
