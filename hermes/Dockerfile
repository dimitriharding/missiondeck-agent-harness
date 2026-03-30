FROM ubuntu:22.04

ENV DEBIAN_FRONTEND=noninteractive

# Install hermes code to /opt/hermes — NOT inside ~/.hermes which is a volume
ENV HERMES_INSTALL_DIR=/opt/hermes

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        curl git bash ca-certificates xz-utils && \
    rm -rf /var/lib/apt/lists/*

# Install Hermes agent (non-interactive, skip the setup wizard)
RUN curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | \
    bash -s -- --skip-setup

ENV PATH="/root/.local/bin:$PATH"

COPY entrypoint.sh /entrypoint.sh
COPY webhook-config.yaml /missiondeck-webhook-config.yaml
RUN chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
CMD ["hermes", "gateway"]
