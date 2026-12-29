# Not an image to run. CI builds it to copy the Gradle modules restored on the runner into the
# sitmun-gradle cache mount, so the Java image builds need no module from Maven Central.
# Usage: docker buildx build --build-context modules=<modules-2 folder> docker/gradle-seed
FROM busybox:1.38.0@sha256:850f8d5ddea5167d5818f023fbbf809d9dcffc9d3c844e597e26b27b401ab7d5
RUN --mount=type=cache,id=sitmun-gradle,target=/root/.gradle \
    --mount=type=bind,from=modules,target=/seed \
    mkdir -p /root/.gradle/caches/modules-2 && \
    cp -r /seed/. /root/.gradle/caches/modules-2/ && \
    rm -f /root/.gradle/caches/modules-2/modules-2.lock /root/.gradle/caches/modules-2/gc.properties
