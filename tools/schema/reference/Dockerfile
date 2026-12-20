# The unmodified FET 7.14.0 engine with a small main() that reads and writes files without generating.
FROM alpine:edge AS build
RUN apk add --no-cache build-base cmake samurai qt6-qtbase-dev
COPY fet /fet
COPY driver.cpp /fet/src/cl/driver.cpp
# Only the command-line program's own main() is renamed; everything else is the original source.
RUN sed -i 's/^int main(int argc/int fet_cl_main(int argc/' /fet/src/cl/fetcl.cpp && sed -i 's/    fetcl.cpp fetcl.h/    fetcl.cpp fetcl.h driver.cpp/' /fet/src/cl/CMakeLists.txt
RUN cmake -G Ninja -S /fet -B /b -DCOMMAND_LINE_ONLY=ON && cmake --build /b --parallel 3 && find /b -name fet-cl -type f -exec cp {} /fet-readwrite \;
FROM alpine:edge
RUN apk add --no-cache qt6-qtbase libstdc++
COPY --from=build /fet-readwrite /usr/local/bin/fet-readwrite
ENTRYPOINT ["fet-readwrite"]
