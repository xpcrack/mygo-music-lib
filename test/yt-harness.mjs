// YouTube 源端到端验证（开发用）：node test/yt-harness.mjs
// 需要本机有 yt-dlp（PATH 或 /opt/homebrew/bin），可选 YT_COOKIES 指向 cookies.txt。
// 远程保险库模式：VAULT_SSH=my-pc VAULT_DIR=/data/music VAULT_URL=http://100.64.0.1:8899
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn as spawnProc, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "songvault-yt-"));
const src = fs.readFileSync(path.join(ROOT, "index.js"), "utf8");

const VAULT_SSH = process.env.VAULT_SSH || "";
const SETTINGS = {};
if (process.env.YT_COOKIES) SETTINGS.ytCookies = process.env.YT_COOKIES;
if (VAULT_SSH) {
  SETTINGS.sshHost = VAULT_SSH;
  SETTINGS.remoteDir = process.env.VAULT_DIR || "/data/music";
  SETTINGS.remoteURL = process.env.VAULT_URL || "";
}
const store = new Map();

function spawnStub(command, args = []) {
  const cmdPath = command.startsWith("/") ? command : command.includes("/") ? path.join(ROOT, command) : command;
  const child = spawnProc(cmdPath, args, { cwd: ROOT });
  const lines = [];
  let buf = "";
  let errOut = "";
  let waiter = null;
  const lineWaiters = [];
  let ended = false;
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      lines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
    while (lineWaiters.length && lines.length) lineWaiters.shift()(lines.shift());
  });
  child.stderr.on("data", (d) => (errOut += d.toString()));
  child.on("error", (e) => {
    errOut += String(e && e.message);
    ended = true;
    while (lineWaiters.length) lineWaiters.shift()(null);
    if (waiter) waiter(1);
  });
  child.on("close", (code) => {
    if (buf) lines.push(buf);
    ended = true;
    while (lineWaiters.length) lineWaiters.shift()(lines.length ? lines.shift() : null);
    if (waiter) waiter(code ?? 1);
  });
  return {
    readLine() {
      if (lines.length) return Promise.resolve(lines.shift());
      if (ended) return Promise.resolve(null);
      return new Promise((r) => lineWaiters.push(r));
    },
    wait() {
      if (ended) return Promise.resolve(child.exitCode ?? 1);
      return new Promise((r) => (waiter = r));
    },
    errorOutput() {
      return Promise.resolve(errOut);
    },
    closeStdin() {
      try {
        child.stdin.end();
      } catch (e) {}
    },
    kill() {
      try {
        child.kill();
      } catch (e) {}
    },
  };
}

globalThis.host = {
  setting: (k) => SETTINGS[k],
  t: (s) => s,
  dir: ROOT,
  dataDir: DATA_DIR,
  storage: {
    get: (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
    set: (k, v) => store.set(k, structuredClone(v)),
    remove: (k) => store.delete(k),
  },
  spawn: spawnStub,
};

const mod = await import("data:text/javascript;base64," + Buffer.from(src, "utf8").toString("base64"));

let failures = 0;
const check = (c, m) => {
  if (!c) failures++;
  console.log(c ? "  ok:" : "  FAIL:", m);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("== 1. search 李志 天空之城（聚合站没有 → YouTube 应排前面）");
const t0 = Date.now();
const s = await mod.search({ query: "李志 天空之城", kind: "tracks", offset: 0 });
console.log("  took", ((Date.now() - t0) / 1000).toFixed(1) + "s", "tracks:", s.tracks.length);
for (const tr of s.tracks.slice(0, 3)) console.log("   -", tr.id, "|", tr.name, "|", tr.artists[0].name, "|", tr.duration);
const yt = s.tracks.find((tr) => String(tr.id).startsWith("yt:"));
check(!!yt, "搜索结果里有 YouTube 曲目");
check(s.tracks[0] && String(s.tracks[0].id).startsWith("yt:"), "YouTube 结果排在前面");
check(!!(yt && yt.album && yt.album.name), "YouTube Music 结果带专辑名: " + (yt && yt.album && yt.album.name));
check(!!(yt && yt.duration > 0), "YouTube Music 结果带时长: " + (yt && yt.duration));
if (!yt) process.exit(1);

console.log("== 2. stream（yt-dlp 落到本机缓存 → file:// m4a）");
const st = await mod.stream({ id: yt.id });
console.log("  type:", st.type, "url:", st.url);
check(st.type === "m4a" && String(st.url).startsWith("file://"), "stream 返回 file:// m4a");
const stPath = decodeURIComponent(String(st.url).replace(/^file:\/\//, ""));
const stt0 = fs.statSync(stPath);
const head0 = fs.readFileSync(stPath).subarray(0, 12);
console.log("  file:", stPath, stt0.size, "head:", JSON.stringify(head0.toString("latin1")));
check(stt0.size > 50000 && head0.subarray(4, 8).toString("latin1") === "ftyp", "缓存文件是 m4a");

console.log("== 3. like → 下载 mp3 → 保险库");
await mod.like({ id: yt.id, on: true });
let rec = null;
for (let i = 0; i < 90; i++) {
  await sleep(1000);
  rec = (store.get("liked") || []).find((r) => r.id === yt.id);
  if (rec && (rec.status === "downloaded" || rec.status === "failed")) break;
}
console.log("  status:", rec && rec.status, "err:", rec && rec.error, "remote:", rec && rec.remote, "file:", rec && rec.file);
check(rec && rec.status === "downloaded", "YouTube 曲目下载完成");
if (rec && rec.status === "downloaded") {
  if (rec.via === "remote") {
    const url = SETTINGS.remoteURL.replace(/\/+$/, "") + "/" + String(rec.remote).split("/").map(encodeURIComponent).join("/");
    const hres = await fetch(url, { method: "HEAD" });
    const total = Number(hres.headers.get("content-length") || 0);
    console.log("  HEAD", hres.status, "size", total, url);
    check(hres.status === 200 && total > 50000, "远端 mp3 可取");
  } else {
    const stt = fs.statSync(rec.file);
    const head = fs.readFileSync(rec.file).subarray(0, 3).toString("latin1");
    console.log("  file:", rec.file, stt.size, "head:", JSON.stringify(head));
    check(stt.size > 50000 && (head.startsWith("ID3") || head[0] === 0xff), "本地 mp3 大小/文件头合理");
  }
  const st2 = await mod.stream({ id: yt.id });
  console.log("  stream after download:", String(st2.url).slice(0, 90), st2.type);
  check(st2.type === "mp3", "下载后 stream 走保险库 mp3");
}

console.log("== 4. unlike（不删文件）");
await mod.like({ id: yt.id, on: false });
check(((store.get("liked") || []).length === 0), "取消点赞后清单为空");
if (rec && rec.via === "remote") {
  const full = SETTINGS.remoteDir + "/" + rec.remote;
  const parent = full.slice(0, full.lastIndexOf("/"));
  const parent2 = parent.slice(0, parent.lastIndexOf("/"));
  spawnSync("ssh", ["-o", "BatchMode=yes", VAULT_SSH, "rm -f '" + full + "'; rmdir '" + parent + "' '" + parent2 + "' 2>/dev/null; true"]);
} else if (rec && rec.file) {
  try {
    fs.unlinkSync(rec.file);
  } catch (e) {}
}

console.log("\n" + (failures ? "FAILED: " + failures : "ALL PASSED"));
process.exit(failures ? 1 : 0);
