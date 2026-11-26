#!/bin/sh
# Runs the plugin's offline checks the way CI does: `orca plugin validate`, `test` and `check`, with
# test/bin first on PATH. Tests run stubs from their own sandbox (src/test-stubs.ts); a test that
# reaches `dispatch`, `orca` or `gh` through PATH hits the copy in test/bin instead, which refuses
# and records the call, and this script then fails.
#
# Usage: test/run.sh            (from any directory)
#   DISPATCH_ORCA_CLI   the orca CLI to run; default: `orca` on PATH, looked up before test/bin is
#                       put in front of it.
# Exit: 0 when all three pass and nothing reached PATH; otherwise 1 (2 when no orca CLI is found).
set -u

here=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cli=${DISPATCH_ORCA_CLI:-$(command -v orca || true)}
if [ -z "$cli" ]; then
  echo "test/run.sh: no orca CLI on PATH; set DISPATCH_ORCA_CLI to its path" >&2
  exit 2
fi
case "$cli" in
  "$here"/test/bin/*)
    echo "test/run.sh: $cli is the test stub, not the orca CLI; set DISPATCH_ORCA_CLI" >&2
    exit 2
    ;;
esac

tripwire=$(mktemp "${TMPDIR:-/tmp}/dispatch-orca-tripwire.XXXXXX") || exit 1
trap 'rm -f "$tripwire"' EXIT
export DISPATCH_ORCA_TRIPWIRE="$tripwire"
PATH="$here/test/bin:$PATH"
export PATH
cd "$here" || exit 1

failed=''
for step in validate test check; do
  echo "==> orca plugin $step ."
  "$cli" plugin "$step" . || failed="$failed $step"
done

if [ -s "$tripwire" ]; then
  echo "test/run.sh: tests ran these through PATH instead of their sandbox's stubs:" >&2
  sed 's/^/  /' "$tripwire" >&2
  failed="$failed path-tripwire"
fi
if [ -n "$failed" ]; then
  echo "test/run.sh: failed:$failed" >&2
  exit 1
fi
echo "test/run.sh: validate, test and check passed; no test reached dispatch, orca or gh on PATH"
