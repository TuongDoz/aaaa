FROM eclipse-temurin:21-jre-jammy
ARG JAR
WORKDIR /opt/ptqd
COPY ${JAR} app.jar
COPY --chmod=755 ops/docker/health.sh /usr/local/bin/ptqd-health
USER 10001:10001
ENTRYPOINT ["java", "-Xmx256m", "-jar", "app.jar"]
