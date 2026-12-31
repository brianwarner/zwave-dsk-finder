# SPDX-License-Identifier: MIT
# Load nvm if npm is not already on PATH
NPM = command -v npm >/dev/null || . "$${NVM_DIR:-$$HOME/.nvm}/nvm.sh"; npm

.PHONY: install build run exclude test lint clean

install:
	$(NPM) ci

build:
	$(NPM) run build

run: build
	$(NPM) start -- $(ARGS)

exclude: build
	$(NPM) start -- --exclude $(ARGS)

test:
	$(NPM) test

lint:
	$(NPM) run lint

clean:
	rm -rf dist coverage
