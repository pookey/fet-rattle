# Unmodified FET 7.14.1 command-line build: the reference the Rattle port is compared with.
FROM alpine:edge AS build
RUN apk add --no-cache build-base cmake samurai qt6-qtbase-dev
COPY . /fet
RUN cmake -G Ninja -S /fet -B /b -DCOMMAND_LINE_ONLY=ON && cmake --build /b --parallel 3 && find /b -name fet-cl -type f -exec cp {} /fet-cl \;
FROM alpine:edge
RUN apk add --no-cache qt6-qtbase libstdc++
COPY --from=build /fet-cl /usr/local/bin/fet-cl
ENTRYPOINT ["fet-cl"]
