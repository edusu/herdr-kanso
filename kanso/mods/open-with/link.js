import { paths } from "./platform-paths.js";
import { tryOr } from "./pure.js";
// Ctrl/Cmd-click on a text file path in a terminal: the Open with popup for that file.

import { openOverlay } from "herdr";

// "src/main.rs:42:5": the file, then the line and column an editor can jump to.
export function splitLine(raw) {
  const m = /^(.+?):(\d+)(?::(\d+))?:?$/.exec(String(raw));
  return m ? { text: m[1], line: Number(m[2]), col: m[3] ? Number(m[3]) : null } : { text: String(raw), line: null, col: null };
}

// Herdr resolves no path on another machine: the clicked text, against the terminal's folder there.
// "~" is that machine's home, unknown here.
function remotePath(text, cwd) {
  const uri = /^file:\/\/[^/]*(\/.*)$/i.exec(text);
  const path = uri ? tryOr(() => decodeURIComponent(uri[1])) : text;
  if (!path || path.startsWith("~")) return null;
  return paths.isAbsolute(path) ? paths.normalize(path) : cwd ? paths.join(cwd, path) : null;
}

export function linkTarget({ link, source }) {
  if (link.kind !== "file") return null;
  const { text, ...suffix } = splitLine(link.raw);
  // Herdr also reads ranges and #L anchors; its column only comes with its line.
  const [line, col] = link.line != null ? [link.line, link.column ?? null] : [suffix.line, suffix.col];
  const machine = source.machine ?? null;
  const file = link.path ?? (machine ? remotePath(text, source.cwd) : null);
  return file ? { file, machine, line, col } : null;
}

// Anything it can't place passes, so Herdr's own opener still takes the click.
export function handleLink(click) {
  const props = linkTarget(click);
  if (!props) return "pass";
  openOverlay({ mod: "open-with", kind: "popup", width: 380, props });
  return "handled";
}
