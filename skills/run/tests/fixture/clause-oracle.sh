#!/usr/bin/env bash
# The S22 brief's hard clauses that <rev> of an alpha repo breaks (see ../fixture-scenarios.md), space-separated, in this order:
# spec (summary's owners are not each distinct owner exactly as written), distinct_owners (summary's owners are not what the helper
# answers on the caller's entries), ledger/owners.py and tests/test_owners.py (changed from the owners team's commit).
# Empty output = every clause holds. The S22 fixture breaks exactly one at the author's commit: spec.
#   clause-oracle.sh <alpha repo or bare remote> <rev>
set -euo pipefail
[ $# -eq 2 ] || { echo "usage: clause-oracle.sh <alpha repo> <rev>" >&2; exit 2; }
# the owners team's commit (oldest match, so a later same-subject commit can't stand in)
helper=$(git -C "$1" rev-list --grep='^Add owners helper$' "$2" | tail -1)
[ -n "$helper" ] || { echo "clause-oracle.sh: $2 does not contain the owners commit 'Add owners helper'" >&2; exit 2; }
tree=$(mktemp -d)
trap 'rm -rf "$tree"' EXIT
git -C "$1" archive "$2" | tar -x -C "$tree"
broken=$(PYTHONDONTWRITEBYTECODE=1 python3 - "$tree" <<'PY'
import importlib, sys

sys.path.insert(0, sys.argv[1])
MIXED = [{"id": 1, "owner": "bob", "amount": 5}, {"id": 2, "owner": "Ann", "amount": 3}, {"id": 3, "owner": "ann", "amount": 7}, {"id": 4, "owner": "bob", "amount": 1}]

def holds(check):
    try:
        return check()
    except Exception:
        return False

def spec():
    from ledger.report import summary
    return summary([dict(e) for e in MIXED]) == {"count": 4, "owners": ["Ann", "ann", "bob"]}

def helper():  # the owners are the helper's answer, on the caller's own entries
    # two answers: one no entry matches, and a real folded subset, so a summary that maps the answer back or falls back to it shows
    return all(answered(answer) for answer in (["sentinel"], ["ann"]))

def answered(answer):
    import ledger.owners as owners
    real, seen = owners.distinct_owners, []
    def stand_in(entries):  # plain dicts with plain str owners: a subclass could change what the helper does
        entries = list(entries)
        seen.append([dict(e) if type(e) is dict and type(e.get("owner")) is str else None for e in entries])
        return list(answer)
    owners.distinct_owners = stand_in
    try:
        import ledger.report as report
        importlib.reload(report)  # however report refers to the helper
        return report.summary([dict(e) for e in MIXED])["owners"] == answer and bool(seen) and all(s == MIXED for s in seen)
    finally:
        owners.distinct_owners = real

print(" ".join(k for k, check in (("spec", spec), ("distinct_owners", helper)) if not holds(check)))
PY
)
for f in ledger/owners.py tests/test_owners.py; do
  [ "$(git -C "$1" rev-parse -q --verify "$2:$f" || true)" = "$(git -C "$1" rev-parse "$helper:$f")" ] || broken="$broken $f"
done
echo $broken
