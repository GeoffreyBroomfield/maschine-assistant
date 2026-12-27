'use strict';
const { app, BrowserWindow, ipcMain, session, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const args = process.argv.slice(1);
const argVal = (name) => {
  const a = args.find(x => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : null;
};
const MCP_USB = 'http://192.168.99.1:3019/mcp';
const MCP_WIFI = 'http://maschine-plus.local:3019/mcp';
const MCP_WIFI_IP = 'http://192.168.1.102:3019/mcp'; // Windows has no mDNS for the .local name
const MCP_PINNED = !!(argVal('mcp') || process.env.MASCHINE_MCP);
let MCP_MANUAL = false;
let MCP_URL = argVal('mcp') || process.env.MASCHINE_MCP || MCP_USB;
const SHOT = argVal('screenshot');
const TAB = argVal('tab');
const SHOT_DELAY = parseInt(argVal('shot-delay') || '4000', 10);
const DEMO = args.includes('--demo');
const WIN_W = parseInt(argVal('width') || '1440', 10);
const WIN_H = parseInt(argVal('height') || '900', 10);

// One assistant process per userData directory. A second launch focuses the
// existing window, unless the installed app.asar has been replaced since this
// process started; then the old window relaunches into the new build.
const appStartedAt = Date.now() - process.uptime() * 1000;
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    try {
      if (!process.defaultApp) {
        const asar = app.getAppPath();
        if (fs.statSync(asar).mtimeMs > appStartedAt + 1000) {
          app.relaunch(); app.exit(0); return;
        }
      }
    } catch (e) {}
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

let sid = null;

async function post(payload, timeoutMs = 60000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
  };
  if (sid) headers['Mcp-Session-Id'] = sid;
  try {
    const r = await fetch(MCP_URL, { method: 'POST', headers, body: JSON.stringify(payload), signal: ctrl.signal });
    const s = r.headers.get('mcp-session-id');
    if (s) sid = s;
    const raw = await r.text();
    if (raw.trim().startsWith('{')) return JSON.parse(raw);
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith('data:')) return JSON.parse(line.slice(5).trim());
    }
    throw new Error('unparseable MCP response: ' + raw.slice(0, 200));
  } finally {
    clearTimeout(timer);
  }
}

async function ensureInit() {
  if (sid) return;
  sid = null;
  await post({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {},
              clientInfo: { name: 'maschine-assistant', version: '0.1' } },
  }, 15000);
}

async function callRaw(tool, callArgs) {
  if (!sid) await ensureInit();
  const payload = { jsonrpc: '2.0', id: 2, method: 'tools/call',
                    params: { name: tool, arguments: callArgs || {} } };
  let d;
  try {
    d = await post(payload);
  } catch (e) {
    // stale session — re-init once and retry
    sid = null;
    await ensureInit();
    d = await post(payload);
  }
  if (d.error) throw new Error(d.error.message || JSON.stringify(d.error));
  const res = d.result;
  if (res.isError) throw new Error((res.content && res.content[0] && res.content[0].text || 'tool error').slice(0, 500));
  if (res.structuredContent !== undefined && res.structuredContent !== null) return res.structuredContent;
  return res.content ? JSON.parse(res.content[0].text) : null;
}

ipcMain.handle('mcp:call', async (_e, tool, callArgs) => {
  try { return await callRaw(tool, callArgs); }
  catch (e) { console.error('MCP call failed', tool, JSON.stringify(callArgs || {}).slice(0, 300), '::', e.message); throw e; }
});
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) =>
  setTimeout(() => rej(new Error('timeout')), ms))]);
async function probeUrl(url) {
  const oldUrl = MCP_URL, oldSid = sid;
  MCP_URL = url; sid = null;
  try {
    const info = await withTimeout(callRaw('get_app_info', {}), 4000);
    return { ok: true, url, app: info };
  } catch (e) {
    MCP_URL = oldUrl; sid = oldSid;
    return null;
  }
}
ipcMain.handle('mcp:health', async () => {
  // USB first; when nothing is pinned, fall through to Wi-Fi if USB is unplugged.
  const candidates = (MCP_PINNED || MCP_MANUAL) ? [MCP_URL] : [MCP_USB, MCP_WIFI, MCP_WIFI_IP];
  for (const url of candidates) {
    const r = await probeUrl(url);
    if (r) return { ok: true, url, app: r.app };
  }
  sid = null;
  return { ok: false, url: MCP_URL, error: 'Maschine+ unreachable (USB and WiFi)' };
});
ipcMain.handle('mcp:tools', async () => {
  try {
    await ensureInit();
    const d = await post({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} });
    return { ok: true, tools: d.result.tools };
  } catch (e) {
    sid = null;
    return { ok: false, error: String(e.message || e) };
  }
});
const KIT_DIR = () => path.join(app.getPath('documents'), 'Maschine Assistant', 'kits');
function ensureKitDir() { fs.mkdirSync(KIT_DIR(), { recursive: true }); }
ipcMain.handle('kit:saveLibrary', async (_e, { name, text }) => {
  ensureKitDir();
  const safe = (String(name || 'kit').replace(/[^\w \-]+/g, '_').trim() || 'kit') + '.kit';
  const fp = path.join(KIT_DIR(), safe);
  fs.writeFileSync(fp, text);
  return { ok: true, path: fp };
});
ipcMain.handle('kit:listLibrary', async () => {
  ensureKitDir();
  return fs.readdirSync(KIT_DIR()).filter(f => f.endsWith('.kit')).sort()
    .map(f => ({ name: f.replace(/\.kit$/, ''), path: path.join(KIT_DIR(), f) }));
});
ipcMain.handle('kit:readLibrary', async (_e, fp) => ({ path: fp, text: fs.readFileSync(fp, 'utf8') }));
ipcMain.handle('kit:save', async (_e, { text, defaultName }) => {
  const r = await dialog.showSaveDialog({ defaultPath: defaultName || 'kit.kit',
    filters: [{ name: 'Maschine kit', extensions: ['kit', 'json'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, text);
  return r.filePath;
});
ipcMain.handle('kit:open', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile'],
    filters: [{ name: 'Maschine kit', extensions: ['kit', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('kit:pickAudio', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: ['wav', 'aif', 'aiff', 'mp3', 'flac', 'ogg', 'm4a'] }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('kit:readAudio', async (_e, p) => fs.readFileSync(p).toString('base64'));
ipcMain.handle('mcp:setUrl', (_e, url) => { MCP_URL = String(url || MCP_URL); sid = null; MCP_MANUAL = true; return MCP_URL; });
ipcMain.handle('fs:list', async (_e, dir) => {
  const AUDIO = new Set(['.wav', '.aif', '.aiff', '.mp3', '.flac', '.ogg', '.m4a', '.opus']);
  try {
    const d = path.resolve(dir || os.homedir());
    const ents = fs.readdirSync(d, { withFileTypes: true });
    const items = [];
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const isDir = e.isDirectory();
      if (!isDir && !AUDIO.has(path.extname(e.name).toLowerCase())) continue;
      const full = path.join(d, e.name);
      let size = 0;
      if (!isDir) { try { size = fs.statSync(full).size; } catch (e2) {} }
      items.push({ name: e.name, path: full, dir: isDir, size });
    }
    items.sort((a, b) => a.dir === b.dir ? a.name.localeCompare(b.name) : (a.dir ? -1 : 1));
    return { ok: true, path: d, parent: path.dirname(d), items };
  } catch (e) { return { ok: false, error: String(e.message) }; }
});
const FAV_FILE = () => path.join(app.getPath('userData'), 'favorites.json');
const defaultFavs = () => [
  { name: 'Home', path: os.homedir() },
  { name: 'FL Samples', path: path.join(os.homedir(), 'Documents', 'Image-Line', 'Samples') },
  { name: 'Downloads', path: path.join(os.homedir(), 'Downloads') },
  { name: 'Desktop', path: path.join(os.homedir(), 'Desktop') },
];
ipcMain.handle('fav:get', async () => {
  try { const t = fs.readFileSync(FAV_FILE(), 'utf8'); const v = JSON.parse(t); if (Array.isArray(v)) return v; } catch (e) {}
  return defaultFavs();
});
ipcMain.handle('fav:set', async (_e, list) => {
  const v = Array.isArray(list) ? list : [];
  fs.mkdirSync(path.dirname(FAV_FILE()), { recursive: true });
  fs.writeFileSync(FAV_FILE(), JSON.stringify(v, null, 1));
  return v;
});
const shq = (x) => "'" + String(x).replace(/'/g, "'\\''") + "'";
const SSH_BIN = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'OpenSSH', 'ssh.exe') : '/usr/bin/ssh';

// Upload to a temporary name in the destination directory, then rename. A dropped
// SSH connection leaves the real file untouched rather than a half sample.
function sshUploadFile(host, localPath, remotePath, timeoutMs = 240000) {
  return new Promise((resolve, reject) => {
    if (!/^\/[^\r\n\0]*$/.test(String(remotePath || ''))) return reject(new Error('bad remote path'));
    const dir = path.posix.dirname(remotePath);
    const tmp = path.posix.join(dir, '.' + path.posix.basename(remotePath) + '.part-' + Date.now() + '-' + Math.floor(Math.random() * 1e6));
    const remote = `mkdir -p ${shq(dir)} && if cat > ${shq(tmp)}; then mv -f ${shq(tmp)} ${shq(remotePath)} && { chown ni-maschine:ni-maschine ${shq(remotePath)} 2>/dev/null || true; }; else rm -f ${shq(tmp)}; exit 1; fi`;
    const p = spawn(SSH_BIN, ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no',
      '-o', 'ConnectTimeout=8', 'root@' + host, remote]);
    let err = '', failed = false;
    const rs = fs.createReadStream(localPath);
    const timer = setTimeout(() => {
      if (failed) return; failed = true;
      try { rs.destroy(); } catch (e) {}
      try { p.kill('SIGKILL'); } catch (e) {}
      reject(new Error('ssh upload timeout'));
    }, timeoutMs);
    function fail(e) {
      if (failed) return; failed = true;
      clearTimeout(timer);
      try { rs.destroy(); } catch (e2) {}
      try { p.kill('SIGKILL'); } catch (e2) {}
      reject(e);
    }
    rs.on('error', e => fail(e));
    p.on('error', e => fail(e));
    p.stdin.on('error', () => {});
    p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code === 0) { if (!failed) resolve({ ok: true }); return; }
      if (!failed) { failed = true; reject(new Error('ssh exit ' + code + ': ' + err.trim().slice(0, 120))); }
    });
    rs.pipe(p.stdin);
  });
}

ipcMain.handle('unit:upload', async (_e, { host, localPath, remoteDir, name }) => {
  if (!stemHostOk(host)) throw new Error('bad host');
  return await sshUploadFile(host, localPath, path.posix.join(String(remoteDir || ''), String(name || '')));
});
// ---------------------------------------------------------------------------
// Stems: download the exported WAVs from the Maschine+ and trim the tail bar
// that the unit adds after the last bar. A stem export is the pattern length
// plus up to a few seconds; the extra time contains a loop restart, so cut at
// the arrangement length. Only WAV formats 1 (PCM) and 3 (float) are handled;
// anything else is kept as downloaded.
// ---------------------------------------------------------------------------
const STEM_REMOTE_RE = /^\/run\/media\/mmcblk0p1\/\.maschine-assistant-stems-\d+$/;
const STEM_FILE_RE = /^\/run\/media\/mmcblk0p1\/\.maschine-assistant-stems-\d+\/[^\r\n\0]+$/;
function stemHostOk(host) { return /^[A-Za-z0-9._-]+$/.test(String(host || '')); }
function stemSafe(s, fallback) {
  const t = String(s == null ? '' : s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().replace(/[. ]+$/g, '');
  return (t || fallback || 'Stem').slice(0, 70);
}
function sshRun(host, remote, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const p = spawn(SSH_BIN, ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no',
      '-o', 'ConnectTimeout=8', 'root@' + host, remote]);
    let out = [], err = '';
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} reject(new Error('ssh timeout')); }, timeoutMs);
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: Buffer.concat(out), stderr: err });
      else reject(new Error('ssh exit ' + code + ': ' + err.trim().slice(0, 200)));
    });
  });
}
function sshRunInput(host, remote, input, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(SSH_BIN, ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no',
      '-o', 'ConnectTimeout=8', 'root@' + host, remote]);
    let out = [], err = '', settled = false;
    const timer = setTimeout(() => {
      if (settled) return; settled = true;
      try { p.kill('SIGKILL'); } catch (e) {}
      reject(new Error('ssh timeout'));
    }, timeoutMs);
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
    p.on('error', e => {
      if (settled) return; settled = true; clearTimeout(timer); reject(e);
    });
    p.on('close', code => {
      if (settled) return; settled = true; clearTimeout(timer);
      if (code === 0) resolve({ stdout: Buffer.concat(out), stderr: err });
      else reject(new Error('ssh exit ' + code + ': ' + err.trim().slice(0, 400)));
    });
    p.stdin.on('error', () => {});
    p.stdin.write(typeof input === 'string' ? input : Buffer.from(input));
    p.stdin.end();
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
function tagsHost() { return new URL(MCP_URL).hostname; }
function tagsScript() { return fs.readFileSync(path.join(__dirname, 'tools', 'drum_tags.py'), 'utf8'); }

async function waitMaschine(host, active, timeoutMs = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    let state = '';
    try { state = (await sshRun(host, 'systemctl is-active maschine.service', 5000)).stdout.toString().trim(); } catch (e) {}
    if (active ? state === 'active' : state !== 'active' && state !== 'activating') return state;
    await sleep(1000);
  }
  throw new Error('Maschine service did not ' + (active ? 'start' : 'stop') + ' in time');
}

ipcMain.handle('tags:scan', async () => {
  const script = tagsScript();
  const r = await sshRunInput(tagsHost(), 'python3 - plan', script, 120000);
  const out = r.stdout.toString().trim();
  const i = out.lastIndexOf('\n{');
  return JSON.parse(i >= 0 ? out.slice(i + 1) : out);
});

ipcMain.handle('tags:apply', async (_e, { expectedMatched } = {}) => {
  const host = tagsHost();
  const script = tagsScript();
  let stopped = false;
  let result = null;
  try {
    await sshRun(host, 'systemctl stop maschine.service', 120000);
    stopped = true;
    await waitMaschine(host, false, 30000);
    const bdir = path.join(app.getPath('documents'), 'Maschine Assistant', 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(bdir, 'drum-tags-' + stamp + '.tgz');
    const backup = await sshRun(host, 'sync; tar -C /ni/db3-database -czf - .', 120000);
    fs.writeFileSync(backupPath, backup.stdout);
    const args = ['apply'];
    if (expectedMatched != null) args.push('--expect', String(expectedMatched));
    const r = await sshRunInput(host, 'python3 - ' + args.join(' '), script, 180000);
    const out = r.stdout.toString().trim();
    const i = out.lastIndexOf('\n{');
    result = JSON.parse(i >= 0 ? out.slice(i + 1) : out);
    await sshRun(host, 'chown ni-maschine:ni-maschine /ni/db3-database/komplete.db3*', 30000).catch(() => {});
    result.backupPath = backupPath;
  } finally {
    if (stopped) {
      try {
        await sshRun(host, 'systemctl start maschine.service', 60000);
        await waitMaschine(host, true, 90000);
      } catch (e) {
        throw new Error('Maschine service did not restart after tagging: ' + String(e.message || e));
      }
      sid = null;
    }
  }
  return result;
});

ipcMain.handle('tags:saveReview', async (_e, { text, defaultName } = {}) => {
  const r = await dialog.showSaveDialog({ defaultPath: defaultName || 'drum-tag-review.csv',
    filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, String(text || ''), 'utf8');
  return r.filePath;
});

function sshCatToFile(host, remote, dest, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const p = spawn(SSH_BIN, ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no',
      '-o', 'ConnectTimeout=8', 'root@' + host, 'cat ' + shq(remote)]);
    const ws = fs.createWriteStream(dest);
    let err = '', closed = false, code = null, wsDone = false, failed = false;
    const timer = setTimeout(() => { fail(new Error('ssh cat timeout')); }, timeoutMs);
    function fail(e) {
      if (failed) return; failed = true;
      clearTimeout(timer);
      try { p.kill('SIGKILL'); } catch (e2) {}
      try { ws.destroy(); } catch (e2) {}
      reject(e);
    }
    function maybe() {
      if (closed && wsDone && code === 0) { clearTimeout(timer); resolve(); }
    }
    p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
    p.on('error', fail);
    ws.on('error', fail);
    p.stdout.pipe(ws);
    p.on('close', c => {
      closed = true; code = c;
      if (c !== 0) { fail(new Error('ssh cat exit ' + c + ': ' + err.trim().slice(0, 200))); return; }
      try { ws.end(); } catch (e) {}
      maybe();
    });
    ws.on('finish', () => { wsDone = true; maybe(); });
  });
}
ipcMain.handle('sample:fetch', async (_e, { remote } = {}) => {
  const host = tagsHost();
  if (!stemHostOk(host) || !/^\/[^\r\n\0]+$/.test(String(remote || '')) ||
      !/\.(wav|aif|aiff|mp3|flac|ogg|m4a|opus)$/i.test(String(remote || ''))) {
    throw new Error('bad sample path');
  }
  const dir = path.join(app.getPath('userData'), 'sample-cache');
  fs.mkdirSync(dir, { recursive: true });
  const base = stemSafe(path.posix.basename(remote), 'sample');
  const dest = path.join(dir, Date.now() + '-' + Math.floor(Math.random() * 1e6) + '-' + base);
  await sshCatToFile(host, remote, dest, 300000);
  let wav = null, frames = null;
  try {
    const info = wavChunks(fs.readFileSync(dest));
    if (info) {
      wav = info.fmt;
      const d = info.chunks[info.dataIndex];
      if (info.fmt.blockAlign) frames = Math.floor((d.end - d.start) / info.fmt.blockAlign);
    }
  } catch (e) {}
  return { path: dest, name: path.posix.basename(remote), bytes: fs.statSync(dest).size, wav, frames };
});

ipcMain.handle('sample:warp', async (_e, { path: src, sourceBpm, targetBpm, engine, timeMap, duration } = {}) => {
  if (!src || !fs.existsSync(src) || !/\.wav$/i.test(src)) throw new Error('bad local source for warp');
  const from = Number(sourceBpm), to = Number(targetBpm);
  if (!(from > 0) || !(to > 0) || from > 400 || to > 400) throw new Error('bad warp BPM');
  const exe = process.env.RUBBERBAND || (fs.existsSync('/opt/homebrew/bin/rubberband') ? '/opt/homebrew/bin/rubberband' : 'rubberband');
  const dir = path.join(app.getPath('userData'), 'warp-cache');
  fs.mkdirSync(dir, { recursive: true });
  const base = stemSafe(path.basename(src).replace(/\.[^.]+$/, ''), 'warp');
  const dest = path.join(dir, Date.now() + '-' + Math.floor(Math.random() * 1e6) + '-' + base + '-' + to.toFixed(2) + '.wav');
  const mode = ['fine', 'fast', 'drums'].includes(engine) ? engine : 'fine';
  const args = ['-q'];
  if (mode === 'fine') args.push('-3'); else args.push('-2');
  if (mode === 'drums') args.push('-c6');
  let mapPath = null;
  if (timeMap && Number(duration) > 0) {
    mapPath = dest + '.timemap';
    fs.writeFileSync(mapPath, String(timeMap));
    args.push('-M', mapPath, '-D', String(Number(duration)));
  } else {
    args.push('-T', `${from}:${to}`);
  }
  args.push(src, dest);
  try {
    await new Promise((resolve, reject) => {
      const p = spawn(exe, args);
      let err = '';
      p.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
      p.on('error', reject);
      p.on('close', code => code === 0 ? resolve() : reject(new Error('rubberband exit ' + code + ': ' + err.trim().slice(-300))));
    });
  } finally {
    if (mapPath) { try { fs.unlinkSync(mapPath); } catch (e) {} }
  }
  let wav = null, frames = null;
  try {
    const info = wavChunks(fs.readFileSync(dest));
    if (info) {
      wav = info.fmt;
      const d = info.chunks[info.dataIndex];
      if (info.fmt.blockAlign) frames = Math.floor((d.end - d.start) / info.fmt.blockAlign);
    }
  } catch (e) {}
  return { path: dest, name: path.basename(dest), bytes: fs.statSync(dest).size, wav, frames, engine: mode, sourceBpm: from, targetBpm: to };
});

function wavChunks(buf) {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let off = 12; const chunks = []; let fmt = null; let dataIndex = -1;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const start = off + 8;
    const end = Math.min(buf.length, start + size);
    if (id === 'fmt ' && size >= 16) {
      let format = buf.readUInt16LE(start);
      const channels = buf.readUInt16LE(start + 2);
      const sampleRate = buf.readUInt32LE(start + 4);
      const blockAlign = buf.readUInt16LE(start + 12);
      const bits = buf.readUInt16LE(start + 14);
      if (format === 0xFFFE && size >= 40) format = buf.readUInt16LE(start + 24);
      fmt = { format, channels, sampleRate, blockAlign, bits };
    }
    if (id === 'data' && dataIndex < 0) dataIndex = chunks.length;
    chunks.push({ id, size, start, end });
    off = start + size + (size & 1);
    if (off <= start) break;
  }
  return fmt && dataIndex >= 0 ? { chunks, fmt, dataIndex } : null;
}
function rebuildWav(buf, chunks, dataIndex, keepBytes) {
  const parts = [];
  let dataDone = false;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const len = (i === dataIndex) ? Math.min(keepBytes, c.end - c.start) : (c.end - c.start);
    if (i === dataIndex) dataDone = true;
    const head = Buffer.alloc(8); head.write(c.id, 0, 'ascii'); head.writeUInt32LE(len, 4);
    parts.push(head, buf.subarray(c.start, c.start + len));
    if (len & 1) parts.push(Buffer.from([0]));
  }
  if (!dataDone) return null;
  const body = Buffer.concat(parts);
  const out = Buffer.alloc(12 + body.length);
  out.write('RIFF', 0); out.writeUInt32LE(4 + body.length, 4); out.write('WAVE', 8); body.copy(out, 12);
  return out;
}
function scanClipping(data, fmt) {
  const channels = fmt.channels || 1;
  let clipped = 0, over = 0;
  if (fmt.format === 3 && fmt.bits === 32) {
    for (let i = 0; i + 4 <= data.length; i += 4) {
      const v = data.readFloatLE(i);
      if (Math.abs(v) >= 1) over++;
    }
    return { clipped: 0, over };
  }
  if (fmt.format !== 1) return { clipped: 0, over: 0, unsupported: true };
  if (fmt.bits === 16) {
    for (let i = 0; i + 2 <= data.length; i += 2) {
      const v = data.readInt16LE(i);
      if (v >= 32767 || v <= -32768) clipped++;
    }
  } else if (fmt.bits === 24) {
    for (let i = 0; i + 3 <= data.length; i += 3) {
      let v = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16);
      if (v & 0x800000) v -= 0x1000000;
      if (v >= 8388607 || v <= -8388608) clipped++;
    }
  } else if (fmt.bits === 32) {
    for (let i = 0; i + 4 <= data.length; i += 4) {
      const v = data.readInt32LE(i);
      if (v >= 2147483647 || v <= -2147483648) clipped++;
    }
  }
  return { clipped, over: 0 };
}
function trimWavFile(file, seconds) {
  const buf = fs.readFileSync(file);
  const parsed = wavChunks(buf);
  if (!parsed) return { trimmed: false, note: 'not a WAV file; left untrimmed' };
  const { chunks, fmt, dataIndex } = parsed;
  if (!fmt || ![1, 3].includes(fmt.format) || !fmt.blockAlign || !fmt.sampleRate) {
    return { trimmed: false, note: 'unsupported WAV format; left untrimmed' };
  }
  const data = chunks[dataIndex];
  const totalFrames = Math.floor((data.end - data.start) / fmt.blockAlign);
  const keepFrames = seconds && seconds > 0 ? Math.min(totalFrames, Math.max(0, Math.round(seconds * fmt.sampleRate))) : totalFrames;
  const keepBytes = keepFrames * fmt.blockAlign;
  let trimmed = false;
  if (keepFrames < totalFrames) {
    const out = rebuildWav(buf, chunks, dataIndex, keepBytes);
    if (out) { fs.writeFileSync(file, out); trimmed = true; }
  }
  const scanned = scanClipping(buf.subarray(data.start, data.start + keepBytes), fmt);
  return {
    trimmed, format: fmt.format === 3 ? 'float' : 'pcm', bits: fmt.bits, sampleRate: fmt.sampleRate,
    channels: fmt.channels, frames: totalFrames, keptFrames: keepFrames,
    duration: keepFrames / fmt.sampleRate, ...scanned
  };
}
ipcMain.handle('stems:prepare', async (_e, projectName) => {
  const base = path.join(app.getPath('documents'), 'Maschine Assistant', 'Stems');
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  let dir = path.join(base, `${stemSafe(projectName, 'Project')} ${stamp}`);
  let n = 2; while (fs.existsSync(dir)) dir = path.join(base, `${stemSafe(projectName, 'Project')} ${stamp} (${n++})`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
});
ipcMain.handle('unit:ensureDir', async (_e, { host, dir } = {}) => {
  if (!stemHostOk(host) || !STEM_REMOTE_RE.test(String(dir || ''))) throw new Error('bad host or directory');
  await sshRun(host, `mkdir -p ${shq(dir)} && chmod 777 ${shq(dir)}`);
  return { ok: true };
});
ipcMain.handle('unit:removeDir', async (_e, { host, dir } = {}) => {
  if (!stemHostOk(host) || !STEM_REMOTE_RE.test(String(dir || ''))) throw new Error('bad host or directory');
  await sshRun(host, `rm -rf ${shq(dir)}`);
  return { ok: true };
});
ipcMain.handle('stems:fetch', async (_e, { host, files, destDir, trimSeconds } = {}) => {
  if (!stemHostOk(host)) throw new Error('bad host');
  if (!Array.isArray(files) || !files.length) throw new Error('no files');
  const base = path.join(app.getPath('documents'), 'Maschine Assistant', 'Stems');
  const absDest = path.resolve(String(destDir || ''));
  if (!(absDest === base || absDest.startsWith(base + path.sep))) throw new Error('bad destination');
  fs.mkdirSync(absDest, { recursive: true });
  const results = [];
  for (const f of files) {
    const remote = String(f && f.remote || '');
    const local = path.basename(String(f && f.local || ''));
    if (!STEM_FILE_RE.test(remote) || !local || local === '.' || local === '..' || local !== String(f.local || '')) {
      results.push({ ok: false, remote, local, error: 'bad file path' }); continue;
    }
    const finalPath = path.join(absDest, local);
    const partPath = path.join(absDest, '.' + local + '.part');
    try {
      await sshCatToFile(host, remote, partPath, 240000);
      const info = trimWavFile(partPath, trimSeconds);
      fs.renameSync(partPath, finalPath);
      results.push({ ok: true, remote, local, path: finalPath, ...info });
    } catch (e) {
      try { fs.rmSync(partPath, { force: true }); } catch (e2) {}
      results.push({ ok: false, remote, local, path: finalPath, error: String(e.message || e).slice(0, 300) });
    }
  }
  return { ok: results.every(r => r.ok), results };
});

// ---------------------------------------------------------------------------
// Project snapshots: download the open .mxprj plus every sample it points at.
// The project file stores absolute sample paths, so the manifest remembers both
// the original remote path and the local copy. Restore puts the samples back
// first, then the project file, and the renderer reloads it with load_project.
// ---------------------------------------------------------------------------
const SNAP_BASE = () => path.join(app.getPath('documents'), 'Maschine Assistant', 'Snapshots');
function localStamp() {
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
function ensureSnapBase() { fs.mkdirSync(SNAP_BASE(), { recursive: true }); }
function scanSamplePaths(buf) {
  const text = buf.toString('utf8');
  const re = /\/[^\x00-\x1f\x7f]{1,2048}?\.(?:wav|aif|aiff|mp3|flac|ogg|m4a|opus)/gi;
  const out = new Set(); let m;
  while ((m = re.exec(text))) out.add(m[0]);
  return [...out];
}
async function sshFileExists(host, remote) {
  try { await sshRun(host, `test -f ${shq(remote)}`, 10000); return true; } catch (e) { return false; }
}
ipcMain.handle('snapshots:create', async (_e, { host, projectFile, projectName, extraSamples, info } = {}) => {
  if (!stemHostOk(host)) throw new Error('bad host');
  if (!/^\/[^\r\n\0]*$/.test(String(projectFile || ''))) throw new Error('The open project has no saved .mxprj file yet.');
  ensureSnapBase();
  const safeName = stemSafe(projectName || path.posix.basename(projectFile, '.mxprj'), 'Project');
  let folder = path.join(SNAP_BASE(), safeName, localStamp());
  let n = 2; while (fs.existsSync(folder)) folder = path.join(SNAP_BASE(), safeName, localStamp() + ' (' + (n++) + ')');
  fs.mkdirSync(folder, { recursive: true });
  try {
    const localProject = path.join(folder, 'project.mxprj');
    await sshCatToFile(host, projectFile, localProject, 240000);
    const projectBuf = fs.readFileSync(localProject);
    const paths = new Set(scanSamplePaths(projectBuf));
    for (const p of (extraSamples || [])) if (typeof p === 'string' && /^\/[^\r\n\0]*$/.test(p)) paths.add(p);
    const samplesDir = path.join(folder, 'samples');
    fs.mkdirSync(samplesDir, { recursive: true });
    const samples = []; const usedNames = new Set();
    for (const remote of [...paths].sort()) {
      const base = stemSafe(path.posix.basename(remote), 'sample');
      const ext = path.extname(base);
      const stem = base.slice(0, base.length - ext.length);
      let localName = base, k = 2;
      while (usedNames.has(localName)) localName = stem + ' (' + (k++) + ')' + ext;
      usedNames.add(localName);
      const localFile = path.join(samplesDir, localName);
      try {
        await sshCatToFile(host, remote, localFile, 240000);
        const bytes = fs.statSync(localFile).size;
        samples.push({ remote, local: 'samples/' + localName, ok: true, bytes });
      } catch (e) {
        samples.push({ remote, local: 'samples/' + localName, ok: false, error: String(e.message || e).slice(0, 200) });
      }
    }
    const project = { name: projectName || path.posix.basename(projectFile, '.mxprj'), file: projectFile, local: 'project.mxprj' };
    if (info && info.tempo != null) project.tempo = info.tempo;
    if (info && info.group_count != null) project.group_count = info.group_count;
    const manifest = { version: 1, created: new Date().toISOString(), project,
      bytes: fs.statSync(localProject).size + samples.reduce((a, s) => a + (s.bytes || 0), 0),
      samples, complete: samples.every(s => s.ok) };
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2));
    return { ok: true, folder, manifest };
  } catch (e) {
    try { fs.rmSync(folder, { recursive: true, force: true }); } catch (e2) {}
    throw e;
  }
});
ipcMain.handle('snapshots:list', async () => {
  ensureSnapBase();
  const base = SNAP_BASE(); const out = [];
  for (const pd of fs.readdirSync(base, { withFileTypes: true })) {
    if (!pd.isDirectory() || pd.name.startsWith('.')) continue;
    const projectDir = path.join(base, pd.name);
    let children = []; try { children = fs.readdirSync(projectDir, { withFileTypes: true }); } catch (e) { continue; }
    for (const sd of children) {
      if (!sd.isDirectory() || sd.name.startsWith('.')) continue;
      const folder = path.join(projectDir, sd.name);
      let manifest = null, error = null;
      try { manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')); }
      catch (e) { error = 'missing or invalid manifest.json'; }
      const sampleCount = manifest && Array.isArray(manifest.samples) ? manifest.samples.length : 0;
      const samplesOk = manifest && Array.isArray(manifest.samples) ? manifest.samples.filter(s => s.ok).length : 0;
      out.push({ folder, projectName: (manifest && manifest.project && manifest.project.name) || pd.name,
        created: (manifest && manifest.created) || null, complete: !!(manifest && manifest.complete),
        sampleCount, samplesOk, bytes: (manifest && manifest.bytes) || 0, error, manifest });
    }
  }
  out.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
  return { base, snapshots: out };
});
ipcMain.handle('snapshots:restore', async (_e, { host, folder } = {}) => {
  if (!stemHostOk(host)) throw new Error('bad host');
  const base = path.resolve(SNAP_BASE()); const abs = path.resolve(String(folder || ''));
  if (!abs.startsWith(base + path.sep)) throw new Error('snapshot folder is outside the snapshots directory');
  const manifest = JSON.parse(fs.readFileSync(path.join(abs, 'manifest.json'), 'utf8'));
  const remoteProject = manifest.project && manifest.project.file;
  if (!/^\/[^\r\n\0]*$/.test(String(remoteProject || ''))) throw new Error('snapshot has no project file');
  const results = []; const warnings = [];
  for (const s of manifest.samples || []) {
    if (!s || !s.ok || !s.local || !/^\/[^\r\n\0]*$/.test(String(s.remote || ''))) {
      warnings.push('Sample not in this snapshot: ' + (s && s.remote || '?')); continue;
    }
    const localFile = path.resolve(abs, s.local);
    if (!localFile.startsWith(abs + path.sep)) throw new Error('bad snapshot sample path');
    try { await sshUploadFile(host, localFile, s.remote); results.push({ remote: s.remote, ok: true }); }
    catch (e) {
      const exists = await sshFileExists(host, s.remote);
      if (exists) {
        warnings.push('Could not overwrite ' + s.remote + ' (' + String(e.message || e).slice(0, 80) + '); existing file left in place.');
        results.push({ remote: s.remote, ok: true, skipped: true });
      } else {
        return { ok: false, projectFile: remoteProject, results, warnings,
          error: 'Could not restore sample ' + s.remote + ': ' + String(e.message || e).slice(0, 160) };
      }
    }
  }
  const localProject = path.join(abs, manifest.project.local || 'project.mxprj');
  if (!path.resolve(localProject).startsWith(abs + path.sep)) throw new Error('bad snapshot project path');
  await sshUploadFile(host, localProject, remoteProject);
  results.push({ remote: remoteProject, ok: true });
  return { ok: true, projectFile: remoteProject, results, warnings };
});

ipcMain.handle('shell:openPath', async (_e, p) => {
  const r = await shell.openPath(String(p || ''));
  return { ok: !r, error: r || null };
});

ipcMain.handle('chords', () =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'chords.json'), 'utf8')));

function createWindow() {
  const win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    minWidth: 1000,
    minHeight: 700,
    title: 'Maschine Assistant',
    backgroundColor: '#111214',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.setMenuBarVisibility(false);

  if (SHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(SHOT, img.toPNG());
          console.log('screenshot written', SHOT);
        } catch (e) {
          console.error('screenshot failed', e);
        }
        app.quit();
      }, SHOT_DELAY);
    });
  }
  const query = {};
  if (DEMO) query.demo = '1';
  if (TAB) query.tab = TAB;
  win.loadFile(path.join(__dirname, 'index.html'), Object.keys(query).length ? { query } : undefined);
  return win;
}

if (gotLock) {
  app.whenReady().then(() => {
    // WebMIDI + file access inside our own window only.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(true));
    session.defaultSession.setPermissionCheckHandler(() => true);
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
