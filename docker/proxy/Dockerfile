# Stage 0, based on Amazon Corretto, to compile the proxy and its project dependency
FROM --platform=$BUILDPLATFORM amazoncorretto:17.0.21@sha256:63909ab3207e3069b87acbdde86854b19f0ced86bdd71a2c08ea9aacd0b9279f AS build-proxy-middleware
WORKDIR /usr/src
COPY gradlew settings.gradle build.gradle gradle.properties .java-version /usr/src/
COPY gradle /usr/src/gradle
COPY sitmun-common /usr/src/sitmun-common
COPY sitmun-proxy /usr/src/sitmun-proxy
# The wrapper calls xargs. Corretto 17.0.21 on Amazon Linux 2023 does not ship findutils.
RUN dnf install -y findutils && dnf clean all
RUN --mount=type=cache,id=sitmun-gradle,target=/root/.gradle \
    GRADLE_USER_HOME=/root/.gradle ./gradlew --no-daemon :sitmun-proxy:build \
    -x :sitmun-proxy:check

# Stage 1, based on Amazon Corretto, to have only the compiled app
FROM amazoncorretto:17.0.21@sha256:63909ab3207e3069b87acbdde86854b19f0ced86bdd71a2c08ea9aacd0b9279f
LABEL org.opencontainers.image.source=https://github.com/sitmun/sitmun
LABEL org.opencontainers.image.licenses=EUPL-1.2
LABEL org.opencontainers.image.description="SITMUN proxy"
LABEL org.opencontainers.image.documentation=https://sitmun.github.io/usuario/instalacion/instalacion/
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"
COPY --from=build-proxy-middleware /usr/src/sitmun-proxy/build/libs/*.jar /usr/src/proxy.jar
WORKDIR /usr/src
ENTRYPOINT ["java", "-jar", "proxy.jar"]
HEALTHCHECK --interval=30s --timeout=30s --start-period=5s --retries=3 CMD curl --fail http://localhost:8080/actuator/health || exit 1
