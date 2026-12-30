FROM golang:1.26-alpine AS build
WORKDIR /src
COPY main.go .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /multiport main.go

FROM scratch
LABEL org.opencontainers.image.source="https://github.com/endpx/dockbench"
LABEL org.opencontainers.image.description="Synthetic HTTP fixture for Dockbench auto-port QA"
COPY --from=build /multiport /multiport
USER 65532:65532
ENV HTTP_PORT=8080
EXPOSE 8080/tcp 9090/tcp
ENTRYPOINT ["/multiport"]
