const invoke = window.__TAURI__?.core?.invoke;
const openDialog = window.__TAURI__?.dialog?.open;
const saveDialog = window.__TAURI__?.dialog?.save;

const editor = document.getElementById("editor");
const preview = document.getElementById("preview");
const filenameEl = document.getElementById("filename");

const MD_FILTER = [{ name: "Markdown", extensions: ["md", "markdown", "txt"] }];

let currentPath = null;
let savedContent = "";

marked.setOptions({ gfm: true, breaks: false });

// --- rendering (debounced) ---
function render() {
  preview.innerHTML = DOMPurify.sanitize(marked.parse(editor.value));
}
let renderTimer;
function onInput() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 120);
  updateTitle();
}
editor.addEventListener("input", onInput);

// --- editor drives preview scroll ---
editor.addEventListener("scroll", () => {
  const max = editor.scrollHeight - editor.clientHeight || 1;
  const ratio = editor.scrollTop / max;
  preview.scrollTop = ratio * (preview.scrollHeight - preview.clientHeight);
});

// --- dirty / filename indicator ---
function basename(p) {
  return p.split(/[\\/]/).pop();
}
function updateTitle() {
  const name = currentPath ? basename(currentPath) : "untitled";
  filenameEl.textContent = name;
  filenameEl.classList.toggle("dirty", editor.value !== savedContent);
}
function markSaved() {
  savedContent = editor.value;
  updateTitle();
}

// --- file ops (Rust does the disk IO) ---
async function open() {
  const path = await openDialog({ filters: MD_FILTER });
  if (!path) return;
  editor.value = await invoke("read_file", { path });
  currentPath = path;
  markSaved();
  render();
}
async function save() {
  if (!currentPath) return saveAs();
  await invoke("write_file", { path: currentPath, content: editor.value });
  markSaved();
}
async function saveAs() {
  const path = await saveDialog({ defaultPath: "untitled.md", filters: MD_FILTER });
  if (!path) return;
  await invoke("write_file", { path, content: editor.value });
  currentPath = path;
  markSaved();
}
async function exportHtml() {
  const path = await saveDialog({ defaultPath: "export.html", filters: [{ name: "HTML", extensions: ["html"] }] });
  if (!path) return;
  const doc = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>body{max-width:760px;margin:40px auto;padding:0 20px;font-family:-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.6;color:#24292e}
pre{background:#f6f8fa;padding:14px;border-radius:6px;overflow:auto}code{background:rgba(27,31,35,.06);padding:.2em .4em;border-radius:3px}
pre code{background:none;padding:0}blockquote{border-left:4px solid #dfe2e5;color:#6a737d;margin:0;padding:0 1em}
table{border-collapse:collapse}th,td{border:1px solid #dfe2e5;padding:6px 12px}img{max-width:100%}</style>
</head><body>${DOMPurify.sanitize(marked.parse(editor.value))}</body></html>`;
  await invoke("write_file", { path, content: doc });
}

// --- toolbar text manipulation ---
function wrap(spec) {
  const [before, after] = spec.split("|");
  const s = editor.selectionStart, e = editor.selectionEnd;
  const sel = editor.value.slice(s, e);
  editor.setRangeText(before + sel + after, s, e, "end");
  if (s === e) editor.selectionStart = editor.selectionEnd = s + before.length;
  editor.focus();
  onInput();
}
function prefixLines(prefix) {
  const s = editor.selectionStart, e = editor.selectionEnd;
  const val = editor.value;
  const lineStart = val.lastIndexOf("\n", s - 1) + 1;
  const block = val.slice(lineStart, e).split("\n").map((l) => prefix + l).join("\n");
  editor.value = val.slice(0, lineStart) + block + val.slice(e);
  editor.focus();
  onInput();
}

// --- toolbar wiring ---
const commands = { open, save, saveAs, exportHtml, print: () => window.print() };
document.getElementById("toolbar").addEventListener("click", (ev) => {
  const btn = ev.target.closest("button");
  if (!btn) return;
  if (btn.dataset.cmd) commands[btn.dataset.cmd]();
  else if (btn.dataset.wrap) wrap(btn.dataset.wrap);
  else if (btn.dataset.prefix) prefixLines(btn.dataset.prefix);
});

// --- keyboard shortcuts ---
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  const map = {
    s: () => (e.shiftKey ? saveAs() : save()),
    o: open,
    b: () => wrap("**|**"),
    i: () => wrap("*|*"),
  };
  if (map[k]) { e.preventDefault(); map[k](); }
});

// --- unsaved-changes guard on window close ---
const getCurrentWindow = window.__TAURI__?.window?.getCurrentWindow;
const ask = window.__TAURI__?.dialog?.ask;
if (getCurrentWindow) {
  const appWindow = getCurrentWindow();
  appWindow.onCloseRequested(async (event) => {
    if (editor.value === savedContent) return; // clean — let it close
    event.preventDefault();
    const discard = await ask("You have unsaved changes. Close without saving?", {
      title: "Unsaved changes",
      kind: "warning",
    });
    if (discard) await appWindow.destroy();
  });
}

render();
updateTitle();
