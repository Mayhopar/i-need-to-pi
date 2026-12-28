#!/bin/bash
# make.sh <checkout of github.com/forktheseguys/pig> : makes it the bundle's pig/ as it is committed, a repository of its own.
# pig/ is the one source. What stands alone beside it (its package.json and the like) is in this folder. Commit and push there.
#
# What the checkout has and pig/ hasn't is deleted, so it must be Pig's, or empty, with nothing uncommitted in it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
bundle="$(git -C "$here" rev-parse --show-toplevel)"
to="$(cd "$1" && pwd -P)"
no() { echo "make.sh: $*" >&2; exit 1; }
[ "$(git -C "$to" rev-parse --show-toplevel 2>/dev/null)" = "$to" ] || no "$to is no checkout"
case "$to/" in "$bundle"/*) no "$to is in the bundle" ;; esac
[ -z "$(git -C "$to" status --porcelain)" ] || no "$to has uncommitted work"
if [ -n "$(git -C "$to" ls-files)" ]; then
	grep -q '"name": "forktheseguys.pig"' "$to/plugin.json" 2>/dev/null || no "$to is not Pig's"
fi
[ -z "$(git -C "$bundle" status --porcelain -- pig docs/shots/pig/repository)" ] || no "commit pig/ first"
git -C "$to" ls-files -z | (cd "$to" && xargs -0 rm -f)
git -C "$bundle" archive HEAD:pig | tar -x -C "$to" --exclude e2e
cp "$here/package.json" "$here/tsconfig.json" "$here/.gitignore" "$here/.gitattributes" "$to/"
version() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["version"])' "$1"; }
[ "$(version "$to/plugin.json")" = "$(version "$to/package.json")" ] || no "plugin.json and package.json differ in version"
