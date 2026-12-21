FROM --platform=$BUILDPLATFORM amazoncorretto:17.0.21@sha256:89dc5d071e9dc43e76e4c5fa380fc507313326b61c4c4b837724c5878f7af95d AS build-mbtiles
WORKDIR /usr/src
COPY gradlew settings.gradle build.gradle gradle.properties .java-version /usr/src/
COPY gradle /usr/src/gradle
COPY sitmun-addons/sitmun-mbtiles /usr/src/sitmun-addons/sitmun-mbtiles
# The wrapper calls xargs. Corretto 17.0.21 on Amazon Linux 2023 does not ship findutils.
RUN dnf install -y findutils && dnf clean all
RUN --mount=type=cache,id=sitmun-gradle,target=/root/.gradle \
    GRADLE_USER_HOME=/root/.gradle ./gradlew --no-daemon :sitmun-mbtiles:build \
    -x :sitmun-mbtiles:check

FROM amazoncorretto:17.0.21@sha256:89dc5d071e9dc43e76e4c5fa380fc507313326b61c4c4b837724c5878f7af95d
LABEL org.opencontainers.image.source=https://github.com/sitmun/sitmun
LABEL org.opencontainers.image.licenses=EUPL-1.2
LABEL org.opencontainers.image.description="SITMUN MBTiles"
LABEL org.opencontainers.image.documentation=https://sitmun.github.io/usuario/instalacion/instalacion/
COPY --from=build-mbtiles /usr/src/sitmun-addons/sitmun-mbtiles/build/libs/*.jar /usr/src/mbtiles.jar
WORKDIR /usr/src
VOLUME ["/tmp/mbtiles"]
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"
ENV JAVA_OPTS="-Xms256m -Xmx512m"
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar mbtiles.jar"]
HEALTHCHECK --interval=30s --timeout=30s --start-period=20s --retries=3 \
  CMD curl --fail http://localhost:8080/actuator/health || exit 1
