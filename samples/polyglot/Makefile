BINARY = bin/polyglot
PYTHON ?= python3

.PHONY: build run test

build:
	go build -o $(BINARY) .

run: build
	./$(BINARY)

test:
	go test ./...
	$(PYTHON) -m unittest discover -s scripts -t .
