#!/bin/zsh
# Type check that can wait: writes what it finds and how it ended.
cd "$(dirname "$0")/../.." && mkdir -p captures && node_modules/.bin/tsc --noEmit > captures/tsc.txt 2>&1; echo "ended with $?" >> captures/tsc.txt
