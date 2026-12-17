FROM rust:1.83-bookworm AS builder
WORKDIR /workspace
COPY rust/thadam-core ./rust/thadam-core
COPY rust/thadam-server ./rust/thadam-server
WORKDIR /workspace/rust/thadam-server
RUN cargo build --release

FROM debian:bookworm-slim
RUN useradd -m thadam
USER thadam
COPY --from=builder /workspace/rust/thadam-server/target/release/thadam-server /usr/local/bin/thadam-server
ENV THADAM_PORT=8787
ENV THADAM_DB_URL=sqlite:///data/thadam-sync.db
EXPOSE 8787
CMD ["thadam-server"]
