
FROM apertium/base:latest

ENV DEBIAN_FRONTEND=noninteractive
ENV APERTIUM_HOME=/opt/apertium

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        git \
        python3 \
        automake \
    && curl -fsSL https://apertium.projectjj.com/apt/install-nightly.sh | bash \
    && apt-get update \
    && apt-get install -f -y --no-install-recommends apertium-all-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/apertium

RUN curl -fsSL https://raw.githubusercontent.com/apertium/apertium-get/main/apertium-get.py \
      -o /usr/local/bin/apertium-get \
    && chmod +x /usr/local/bin/apertium-get \
    && /usr/local/bin/apertium-get -d 1 quz-spa \
    && test -d /opt/apertium/apertium-quz-spa

WORKDIR /app

COPY . .

EXPOSE 2737

ENTRYPOINT ["python3", "/app/server.py"]