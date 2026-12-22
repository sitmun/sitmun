# Not an image to run. CI builds it to copy the Gradle modules restored on the runner into the
# sitmun-gradle cache mount, so the Java image builds need no module from Maven Central.
# Usage: docker buildx build --build-context modules=<modules-2 folder> docker/gradle-seed
FROM busybox:1.37.0@sha256:5b0da975d434fb4475a57a353c505122dffbe8b066b7414a3a4391e20bc41028
RUN --mount=type=cache,id=sitmun-gradle,target=/root/.gradle \
    --mount=type=bind,from=modules,target=/seed \
    mkdir -p /root/.gradle/caches/modules-2 && \
    cp -r /seed/. /root/.gradle/caches/modules-2/ && \
    rm -f /root/.gradle/caches/modules-2/modules-2.lock /root/.gradle/caches/modules-2/gc.properties
