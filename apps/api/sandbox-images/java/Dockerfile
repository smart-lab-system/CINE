# apps/api/sandbox-images/java/Dockerfile — build context: apps/api/sandbox-images
# Image chạy bài Java qua bộ chạy gọi hàm CineHarness (spec C). JDK 17, cùng nguồn với playground-console.
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends openjdk-17-jdk-headless \
 && rm -rf /var/lib/apt/lists/*
# uid khớp SANDBOX_UID / GUARD_UID trong docker-args.ts (cùng khuôn cpp/python).
RUN useradd --uid 64000 --no-create-home --no-log-init --shell /usr/sbin/nologin sandbox \
 && useradd --uid 64001 --no-create-home --no-log-init --shell /usr/sbin/nologin cine-guard
COPY java/harness/CineHarness.java java/harness/Node.java java/harness/ListNode.java java/harness/TreeNode.java /opt/cine/src/
RUN javac --release 17 -encoding UTF-8 -proc:none -d /opt/cine /opt/cine/src/*.java \
 && rm -rf /opt/cine/src
USER 64000:64000
