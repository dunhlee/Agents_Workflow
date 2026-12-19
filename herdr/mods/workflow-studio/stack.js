// Prints the name of each stack marker file ("$2"...) found directly in folder "$1", one per line.
// A folder that does not exist yet prints nothing.
export const STACK_PROBE_SH = 'd="$1"; shift; [ -d "$d" ] || exit 0; for f in "$@"; do [ -e "$d/$f" ] && printf "%s\\n" "$f"; done; exit 0';

// Marker files at a project's root, per stack. A folder whose markers point at one stack gets it;
// none, or more than one (a polyglot root), gets "general", whose gates the lead configures.
export const STACK_MARKERS = {
  rust: ["Cargo.toml"],
  go: ["go.mod"],
  typescript: ["package.json", "tsconfig.json"],
  python: ["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "Pipfile"],
};

// { stack, found: [marker files] } for the marker names a probe printed.
export function stackFromMarkers(found) {
  const stacks = Object.keys(STACK_MARKERS).filter((k) => STACK_MARKERS[k].some((f) => found.includes(f)));
  return { stack: stacks.length === 1 ? stacks[0] : "general", found, stacks };
}
