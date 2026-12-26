'use strict';
const { app, BrowserWindow, ipcMain, session, dialog } = require('electron');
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
const DEMO = args.includes('--demo');
const WIN_W = parseInt(argVal('width') || '1440', 10);
const WIN_H = parseInt(argVal('height') || '900', 10);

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

ipcMain.handle('mcp:call', (_e, tool, callArgs) => callRaw(tool, callArgs));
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
ipcMain.handle('unit:upload', async (_e, { host, localPath, remoteDir, name }) => {
  return await new Promise((resolve, reject) => {
    const remote = `mkdir -p ${shq(remoteDir)} && cat > ${shq(remoteDir + '/' + name)}`;
    const p = spawn(SSH_BIN, ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no',
      '-o', 'ConnectTimeout=8', 'root@' + host, remote]);
    let err = '';
    p.stderr.on('data', d => { err += d; });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve({ ok: true })
      : reject(new Error('ssh exit ' + code + ': ' + err.trim().slice(0, 120))));
    fs.createReadStream(localPath).pipe(p.stdin);
  });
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
      }, 4000);
    });
  }
  win.loadFile(path.join(__dirname, 'index.html'), DEMO ? { query: { demo: '1' } } : undefined);
  return win;
}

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
