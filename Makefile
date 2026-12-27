ZIRAN ?= ../../ziran/ziran/ziran
BUILD_DIR ?= $(CURDIR)/build

.PHONY: all check
all:
	mkdir -p $(BUILD_DIR)
	$(ZIRAN) build src/app.tsx --target zx -o $(BUILD_DIR)/auth.zx

check:
	$(ZIRAN) check src/app.tsx
