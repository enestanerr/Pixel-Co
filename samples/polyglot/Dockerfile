FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY main.go ./
COPY internal ./internal
RUN CGO_ENABLED=0 go build -o /out/polyglot .

FROM alpine:3.20
COPY --from=build /out/polyglot /usr/local/bin/polyglot
EXPOSE 8080
USER nobody
ENTRYPOINT ["/usr/local/bin/polyglot"]
