#!/usr/bin/env bash
set -euo pipefail

node scripts/build-site.mjs
node scripts/validate-site.mjs
