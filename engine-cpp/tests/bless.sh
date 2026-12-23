#!/bin/sh
# After a rule was changed on purpose: writes the answers of the engine as it is now into the test files, so that only the next change
# that nobody wanted fails. Look at what differed first (ctest). usage: engine-cpp/tests/bless.sh path/to/tpwtch-cli
set -e
cli=$(realpath "$1")
cd "$(dirname "$0")/.."
old=$(mktemp -d) new=$(mktemp -d)
cmake -E chdir "$old" cmake -E tar xf "$PWD/tests/answers.tar.xz"
"$cli" replay . | tail -1
for x in states suites views bots games checks; do "$cli" $x "$old/$x.jsonl" . "$new/$x.jsonl" | tail -1; done
(cd "$new" && tar -cf - *.jsonl | xz -6 --lzma2=dict=128MiB > "$OLDPWD/tests/answers.tar.xz")
rm -r "$old" "$new"
