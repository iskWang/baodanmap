FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
COPY cmd ./cmd
COPY internal ./internal
COPY migrations ./migrations
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -o /out/ ./cmd/api ./cmd/migrate

FROM alpine:3.23
WORKDIR /app
COPY --from=build /out/ ./
USER 65532:65532
EXPOSE 8000
CMD ["./api"]
