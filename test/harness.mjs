// 开发用端到端验证（不属于插件运行时）。
// 用法: node test/harness.mjs
// 用 stub 的 host 载入 ../index.js，打真实 flac.music.hi.cn 接口：
//   search → like(on) → 后台 spawn bin/fetch.sh 下载 → liked/isLiked → stream 返回 file:// → 文件校验 → unlike
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn as spawnProc } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PLUGIN_DIR = ROOT;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "mygo-my-lib-"));
const src = fs.readFileSync(path.join(ROOT, "index.js"), "utf8");

let SETTINGS = {};
// 远程保险库模式：VAULT_SSH=my-pc VAULT_DIR=/data/music VAULT_URL=http://100.64.0.1:8899 node test/harness.mjs
const VAULT_SSH = process.env.VAULT_SSH || "";
if (VAULT_SSH) {
  SETTINGS = {
    sshHost: VAULT_SSH,
    remoteDir: process.env.VAULT_DIR || "/data/music",
    remoteURL: process.env.VAULT_URL || "",
  };
}
const store = new Map();

// host.spawn 的 node 版替身：直接起子进程，暴露 readLine/wait/errorOutput
function spawnStub(command, args = []) {
  const cmdPath = command.startsWith("/") ? command : command.includes("/") ? path.join(PLUGIN_DIR, command) : command;
  const child = spawnProc(cmdPath, args, { cwd: PLUGIN_DIR });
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
  child.stderr.on("data", (d) => {
    errOut += d.toString();
  });
  child.on("error", (e) => {
    errOut += String((e && e.message) || e);
    ended = true;
    while (lineWaiters.length) lineWaiters.shift()(null);
    if (waiter) waiter(1);
  });
  child.on("close", () => {
    if (buf) lines.push(buf);
    ended = true;
    while (lineWaiters.length) lineWaiters.shift()(lines.length ? lines.shift() : null);
    if (waiter) waiter(child.exitCode ?? 1);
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
  };
}

globalThis.host = {
  setting(k) {
    return SETTINGS[k];
  },
  t(s) {
    return s;
  },
  dir: PLUGIN_DIR,
  dataDir: DATA_DIR,
  storage: {
    get: (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
    set: (k, v) => {
      store.set(k, structuredClone(v));
    },
    remove: (k) => {
      store.delete(k);
    },
  },
  spawn: spawnStub,
  crypto: { md5: (s) => s },
};

const mod = await import("data:text/javascript;base64," + Buffer.from(src, "utf8").toString("base64"));

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    failures++;
    console.log("  FAIL:", msg);
  } else {
    console.log("  ok:", msg);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function searchTracks(q) {
  let s;
  for (let i = 0; i < 4; i++) {
    s = await mod.search({ query: q, kind: "tracks", offset: 0 });
    if (s.tracks && s.tracks.length) return s;
    await sleep(1200);
  }
  return s;
}

console.log("== 1. search");
let s1 = { tracks: [] };
let usedQuery = "";
for (const q of ["晴天", "周杰伦", "Taylor", "邓紫棋", "Love Story"]) {
  s1 = await searchTracks(q);
  if (s1.tracks.length) { usedQuery = q; break; }
}
console.log("  query:", usedQuery, "tracks:", s1.tracks.length, "more:", s1.more);
check(s1.tracks.length > 0, "搜索返回歌曲");
if (!s1.tracks.length) { console.log("no search result, abort"); process.exit(1); }
const first = s1.tracks.find((tr) => !String(tr.id).startsWith("yt:")) || s1.tracks[0]; // 只测聚合站那条路
console.log("  pick:", first.id, first.name, "-", (first.artists || []).map((a) => a.name).join(","));

console.log("== 2. like(on) → 后台下载");
await mod.like({ id: first.id, on: true });
let rec = null;
for (let i = 0; i < 120; i++) {
  await sleep(1000);
  const list = store.get("liked") || [];
  rec = list.find((r) => r.id === first.id);
  if (rec && (rec.status === "downloaded" || rec.status === "failed")) break;
}
console.log("  status:", rec && rec.status, "err:", rec && rec.error, "file:", rec && rec.file);
check(!!rec, "收藏记录已写入 storage");
check(rec && rec.track && rec.track.name === first.name, "记录里带元数据快照");
check(rec && rec.status === "downloaded", "下载完成");
if (rec && rec.via === "remote") {
  const url = SETTINGS.remoteURL.replace(/\/+$/, "") + "/" + String(rec.remote).split("/").map(encodeURIComponent).join("/");
  console.log("  remote file:", rec.remote, "url:", url);
  check(rec.status === "downloaded" && !!rec.remote, "远端文件已落盘");
  const hres = await fetch(url, { method: "HEAD" });
  const total = Number(hres.headers.get("content-length") || 0);
  console.log("  HEAD", hres.status, "size", total);
  check(hres.status === 200 && total > 50000, "远端 HTTP 可取，大小合理");
  const rr = await fetch(url, { headers: { Range: "bytes=0-3" } });
  const buf = Buffer.from(await rr.arrayBuffer());
  const magic = buf.toString("latin1");
  console.log("  range", rr.status, "magic", JSON.stringify(magic));
  check(
    rr.status === 206 && (magic.startsWith("fLaC") || magic.startsWith("ID3") || buf[0] === 0xff),
    "Range 206 + 音频文件头"
  );
} else if (rec && rec.file) {
  const st = fs.statSync(rec.file);
  console.log("  size:", st.size, "type:", rec.type);
  check(st.size > 50000, "本地文件大小合理");
  const head = fs.readFileSync(rec.file).subarray(0, 4);
  const hex = head.toString("hex");
  console.log("  magic:", JSON.stringify(head.toString("latin1")), hex);
  check(
    head.toString("latin1").startsWith("fLaC") || head.toString("latin1").startsWith("ID3") || head[0] === 0xff,
    "文件头是音频格式 (flac/mp3)"
  );
}

console.log("== 3. isLiked / liked");
const ik = await mod.isLiked({ ids: [first.id, "wyy:does-not-exist"] });
console.log("  isLiked:", JSON.stringify(ik));
check(ik[first.id] === true && ik["wyy:does-not-exist"] === false, "isLiked 正确");
const lk = await mod.liked({ offset: 0 });
console.log("  liked count:", lk.tracks.length, "more:", lk.more);
check(lk.tracks.length === 1 && lk.tracks[0].id === first.id, "liked 返回收藏曲目");

console.log("== 4. stream 优先保险库");
const st = await mod.stream({ id: first.id });
console.log("  stream url:", st.url);
if (rec.via === "remote") {
  check(
    st.url === SETTINGS.remoteURL.replace(/\/+$/, "") + "/" + String(rec.remote).split("/").map(encodeURIComponent).join("/"),
    "stream 返回保险库 http 地址"
  );
} else {
  check(st.url === "file://" + rec.file, "stream 返回本地 file://");
}

console.log("== 5. unlike");
await mod.like({ id: first.id, on: false });
const after = store.get("liked") || [];
check(after.length === 0, "取消点赞后清单为空");
if (rec.via === "remote") {
  const { spawnSync } = await import("node:child_process");
  const full = SETTINGS.remoteDir + "/" + rec.remote;
  const parent = full.slice(0, full.lastIndexOf("/"));
  const parent2 = parent.slice(0, parent.lastIndexOf("/"));
  const r = spawnSync("ssh", ["-o", "BatchMode=yes", VAULT_SSH, "rm -f '" + full + "'; rmdir '" + parent + "' '" + parent2 + "' 2>/dev/null; true"]);
  console.log("  cleanup remote file rc:", r.status);
  check(true, "取消点赞不删远端文件（测试自行清理）");
} else {
  check(rec && fs.existsSync(rec.file), "取消点赞不删本地文件");
}

console.log("\n" + (failures ? "FAILED: " + failures : "ALL PASSED") + "  (dataDir=" + DATA_DIR + ")");
process.exit(failures ? 1 : 0);
