import { paths } from "./platform-paths.js";
import { tryOr } from "./pure.js";
// Ctrl/Cmd-click on a text file path in a terminal: the Open with popup for that file.

import { openOverlay, readTextFile } from "herdr";

// "src/main.rs:42:5": the file, then the line and column an editor can jump to.
export function splitLine(raw) {
  const m = /^(.+?):(\d+)(?::(\d+))?:?$/.exec(String(raw));
  return m ? { text: m[1], line: Number(m[2]), col: m[3] ? Number(m[3]) : null } : { text: String(raw), line: null, col: null };
}

// Prose puts punctuation after a path ("see crates/a/PORTING.md,"); Herdr keeps it in the link and finds no file.
const TRAILING = /[.,;:!?)\]}'"`]+$/;

// Herdr resolves no path on another machine, or with that punctuation: the clicked text, against the terminal's folder.
// "~" is that machine's home, unknown here.
function clickedPath(text, cwd) {
  const uri = /^file:\/\/[^/]*(\/.*)$/i.exec(text);
  const path = uri ? tryOr(() => decodeURIComponent(uri[1])) : text;
  if (!path || path.startsWith("~")) return null;
  return paths.isAbsolute(path) ? paths.normalize(path) : cwd ? paths.join(cwd, path) : null;
}

export async function linkTarget({ link, source }) {
  if (link.kind !== "file") return null;
  const { text, ...suffix } = splitLine(String(link.raw).replace(TRAILING, ""));
  // Herdr also reads ranges and #L anchors; its column only comes with its line.
  const [line, col] = link.line != null ? [link.line, link.column ?? null] : [suffix.line, suffix.col];
  const machine = source.machine ?? null;
  if (link.path) return { file: link.path, machine, line, col };
  const file = clickedPath(text, source.cwd);
  // Here, only a file that exists: a missing one stays Herdr's. On another machine Herdr can't check either.
  if (!file || (!machine && (await readTextFile(file)) === null)) return null;
  return { file, machine, line, col };
}

// Anything it can't place passes, so Herdr's own opener still takes the click.
export async function handleLink(click) {
  const props = await linkTarget(click);
  if (!props) return "pass";
  openOverlay({ mod: "open-with", kind: "popup", width: 380, props });
  return "handled";
}
