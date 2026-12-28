#!/bin/bash
# make.sh <checkout of github.com/forktheseguys/pig> : makes it the bundle's pig/ as it is now, a repository of its own.
# pig/ is the one source. What stands alone beside it (its package.json and the like) is in this folder. Commit and push there.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
to="$(cd "$1" && pwd)"
[ -d "$to/.git" ] || { echo "$to is no checkout" >&2; exit 1; }
rsync -a --delete --exclude .git --exclude node_modules --exclude e2e "$here/../../../../pig/" "$to/"
cp "$here/package.json" "$here/tsconfig.json" "$here/.gitignore" "$to/"
version() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["version"])' "$1"; }
[ "$(version "$to/plugin.json")" = "$(version "$to/package.json")" ] || { echo "plugin.json and package.json differ in version" >&2; exit 1; }
