import { loadOpenWith } from "./mod-fixtures.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { clone, load } from "./helpers.mjs";

function psLiteral(text) {
  assert.equal(text[0], "'");
  let value = "", i = 1;
  const quotes = "'‘’‚‛";
  for (; i < text.length; i++) {
    const ch = text[i];
    if (!quotes.includes(ch)) value += ch;
    else if (quotes.includes(text[i + 1] ?? "\0")) { value += ch; i++; }
    else return { value, rest: text.slice(i + 1) };
  }
  assert.fail("Unterminated PowerShell literal");
}

// Open with on Windows, and the last command it launched.
const onWindows = async () => {
  let command;
  const { OpenWith } = await loadOpenWith({
    exec: async (_program, args) => { command = args.at(-1); return { code: 0 }; },
  });
  const view = Object.assign(new OpenWith(), { platform: "windows" });
  return { view, command: () => command };
};

test("Windows launch keeps all PowerShell single quotes inside literals", async () => {
  const { view, command: launched } = await onWindows();
  for (const quote of "'‘’‚‛") {
    const path = `C:\\repo\\report${quote}); Write-Output marker; #.txt`;
    const cli = `C:\\Users\\O${quote}Brien\\editor.exe`;
    await view.spawn(cli, [path]);
    const command = launched();
    const prefix = "Start-Process -FilePath ";
    const executable = psLiteral(command.slice(command.indexOf(prefix) + prefix.length));
    assert.equal(executable.value, cli);
    assert.ok(executable.rest.startsWith(" -ArgumentList "));
    const argument = psLiteral(executable.rest.slice(" -ArgumentList ".length));
    assert.equal(argument.value, `"${path}"`);
    assert.equal(argument.rest, " -ErrorAction Stop");
  }
});

test("Windows arguments retain spaces, empty strings, quotes and trailing slashes", async () => {
  const { view, command: launched } = await onWindows();
  await view.spawn("editor.exe", ["--remote", "ssh-remote+host", "C:\\My Project\\", "", 'a"b', 'a\\"b']);
  const command = launched();
  const executable = psLiteral(command.slice(command.indexOf("Start-Process -FilePath ") + "Start-Process -FilePath ".length));
  const argument = psLiteral(executable.rest.slice(" -ArgumentList ".length));
  assert.equal(argument.value, String.raw`"--remote" "ssh-remote+host" "C:\My Project\\" "" "a\"b" "a\\\"b"`);
  for (const invalid of ["a\0b", "a\rb", "a\nb"]) {
    assert.throws(() => view.spawn("editor.exe", [invalid]), /Invalid path/);
  }
});

test("The link rule takes the same files the preview reads as text", async () => {
  const { TEXT } = await load("open-with/kinds.js", ["TEXT"]);
  const [rule] = JSON.parse(readFileSync(new URL("../kanso/mods/open-with/mod.json", import.meta.url), "utf8")).link_handlers;
  assert.equal(rule.kind, "file");
  assert.deepEqual(/\(\?:([\w|]+)\)/.exec(rule.pattern)[1].split("|").toSorted(), clone(TEXT).toSorted());
  const pattern = new RegExp(rule.pattern.replace(/^\(\?i\)/, ""), "i");
  for (const path of ["/r/src/main.RS", "src/a.json:42:5", "/r/README.md", "crates/a/PORTING.md,", "src/a.rs:7)."]) assert.match(path, pattern);
  for (const path of ["/r/shot.png", "/r/a.jsonl", "/r/a.rs.bak", "/r/shot.png,"]) assert.doesNotMatch(path, pattern);
});

test("A clicked file opens Open with at its line, here or on another machine", async () => {
  const opened = [];
  const { handleLink } = await load("open-with/link.js", ["handleLink"], {
    openOverlay: (spec) => { opened.push(spec.props); return "o1"; },
    readTextFile: async (path) => (path === "/r/crates/a/PORTING.md" ? "# Porting" : null),
  });
  const here = { terminal: "t1", machine: null, cwd: "/r", pane: "p1", tab: "1", space: "s1" };
  const there = { ...here, machine: "box", cwd: "/srv/app" };
  assert.equal(await handleLink({ link: { kind: "file", raw: "src/a.rs:42:5", path: "/r/src/a.rs" }, source: here }), "handled");
  assert.equal(await handleLink({ link: { kind: "file", raw: "./src/b.py:7", path: null }, source: there }), "handled");
  assert.equal(await handleLink({ link: { kind: "file", raw: "file://box/srv/a%20b.md", path: null }, source: there }), "handled");
  assert.equal(await handleLink({ link: { kind: "file", raw: "src/a.rs:5-12", path: "/r/src/a.rs", line: 5 }, source: here }), "handled");
  assert.equal(await handleLink({ link: { kind: "file", raw: "src/a.rs#L9", path: "/r/src/a.rs", line: 9 }, source: here }), "handled");
  assert.equal(await handleLink({ link: { kind: "file", raw: "crates/a/PORTING.md,", path: null }, source: here }), "handled");
  assert.deepEqual(clone(opened), [
    { file: "/r/src/a.rs", machine: null, line: 42, col: 5 },
    { file: "/srv/app/src/b.py", machine: "box", line: 7, col: null },
    { file: "/srv/a b.md", machine: "box", line: null, col: null },
    { file: "/r/src/a.rs", machine: null, line: 5, col: null },
    { file: "/r/src/a.rs", machine: null, line: 9, col: null },
    { file: "/r/crates/a/PORTING.md", machine: null, line: null, col: null },
  ]);
  for (const click of [
    { link: { kind: "url", raw: "https://x.dev", url: "https://x.dev" }, source: here },
    { link: { kind: "file", raw: "missing.rs", path: null }, source: here },
    { link: { kind: "file", raw: "src/gone.md,", path: null }, source: here },
    { link: { kind: "file", raw: "~/a.rs", path: null }, source: there },
  ]) assert.equal(await handleLink(click), "pass");

  let args;
  const { OpenWith } = await load("open-with/main.js", ["OpenWith"], { exec: async (_program, a) => { args = a; return { code: 0 }; } });
  const view = new OpenWith(); view.platform = "macos";
  const cursor = { id: "cursor", name: "Cursor", family: "vscode", bin: "Contents/Resources/app/bin/cursor" };
  await view.launch(cursor, { app: "/Applications/Cursor.app" }, "/r/src/a.rs", null, "/r/src/a.rs:42:5");
  assert.deepEqual(clone(args.slice(-3)), ["/Applications/Cursor.app/Contents/Resources/app/bin/cursor", "--goto", "/r/src/a.rs:42:5"]);
});

const chooser = async ({ exec, tree = { id: "root", children: [] } }) => {
  const { gpuiHost, texts, find, calls } = await import("./helpers.mjs");
  const closed = [];
  const store = {};
  const { OpenWith } = await loadOpenWith({
    ...gpuiHost(), exec, layout: () => tree, props: () => ({ file: "/repo/README.md", overlay: "ov" }), closeOverlay: (id) => closed.push(id),
    shared: (key) => store[key], setShared: (key, value) => { store[key] = value; }, theme: () => ({}), win: () => ({ platform: "macos" }),
    focused: () => null, panes: () => [], spaces: () => [], home: () => "/home/me", appHome: () => "/app",
  });
  const pending = [];
  const cx = { spawn: (fn) => pending.push(fn(cx)), notify() {}, focus_handle: () => ({ focus() {}, is_focused: () => false }), stop_propagation() {} };
  const view = new OpenWith();
  view.init({}, cx);
  const settle = async () => { while (pending.length) await pending.shift(); };
  const press = (label) => calls(find(view.render(cx), (el) => calls(el, "accessibility_label").some((c) => c[1] === label)), "on_click").at(-1).at(-1)({}, cx);
  return { view, cx, closed, settle, press, words: () => texts(view.render(cx)) };
};

test("A failed look for editors says so and offers Retry, which looks again", async () => {
  let fail = true;
  const { settle, press, words } = await chooser({ exec: async () => { if (fail) throw new Error("no shell"); return { code: 0, stdout: "", stderr: "" }; } });
  await settle();
  assert.ok(words().includes("Could not look for editors"), "the failure, not a loading list");
  fail = false;
  press("Retry");
  await settle();
  assert.ok(!words().includes("Could not look for editors"), "Retry looked again");
});


test("A scan that exits with an error, or fails after an empty one, shows the failure with Retry, never Install an editor", async () => {
  let answer = { code: 1, stdout: "", stderr: "sh: denied" };
  const { settle, press, words } = await chooser({ exec: async () => answer });
  await settle();
  assert.ok(words().includes("Could not look for editors"), "a failed exit is no empty result");
  answer = { code: 0, stdout: "", stderr: "" };
  press("Retry");
  await settle();
  assert.ok(words().includes("Look again"), "a clean scan that found nothing");
  answer = { code: 1, stdout: "", stderr: "sh: denied" };
  press("Look again");
  await settle();
  assert.ok(words().includes("Could not look for editors"), "the failed rescan says so");
});

test("Preview in the panel is left out on a layout with no panel or one that is not kansō's", async () => {
  for (const tree of [{ id: "root", children: [] }, { id: "root", children: [{ id: "panel-body", children: [] }] }]) {
    const { view, settle, words } = await chooser({ exec: async () => ({ code: 0, stdout: "", stderr: "" }), tree });
    await settle();
    assert.ok(!words().includes("Preview in the panel"));
    assert.ok(!view.list().some((e) => e.builtin));
  }
});
