FROM alpine:edge
RUN apk add --no-cache build-base qt6-qtbase-dev
COPY timetable_defs.h timetable_defs.cpp driver.cpp /src/
WORKDIR /src
RUN g++ -std=c++17 -O1 -fPIC $(pkg-config --cflags Qt6Core) driver.cpp timetable_defs.cpp -o /rngref $(pkg-config --libs Qt6Core)
ENTRYPOINT ["/rngref"]
