#!/usr/bin/env bash
# Builds the native host from the collection checkout.
set -euCo pipefail
unset CDPATH
tools=$(cd "$(dirname "$0")" && pwd -P)
exec bash "$tools/../incubator/tooling/wasi-host/share/build-host.sh" "$@"
