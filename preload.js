'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('maschine', {
  call: (tool, args) => ipcRenderer.invoke('mcp:call', tool, args),
  health: () => ipcRenderer.invoke('mcp:health'),
  setUrl: (url) => ipcRenderer.invoke('mcp:setUrl', url),
  uploadSample: (host, localPath, remoteDir, name) => ipcRenderer.invoke('unit:upload', { host, localPath, remoteDir, name }),
  listDir: (dir) => ipcRenderer.invoke('fs:list', dir),
  getFavorites: () => ipcRenderer.invoke('fav:get'),
  setFavorites: (list) => ipcRenderer.invoke('fav:set', list),
  tools: () => ipcRenderer.invoke('mcp:tools'),
  chords: () => ipcRenderer.invoke('chords'),
  platform: process.platform,
  saveKit: (text, name) => ipcRenderer.invoke('kit:save', { text, defaultName: name }),
  saveLibrary: (name, text) => ipcRenderer.invoke('kit:saveLibrary', { name, text }),
  listLibrary: () => ipcRenderer.invoke('kit:listLibrary'),
  readLibrary: (fp) => ipcRenderer.invoke('kit:readLibrary', fp),
  openKit: () => ipcRenderer.invoke('kit:open'),
  pickAudio: () => ipcRenderer.invoke('kit:pickAudio'),
  readAudio: (p) => ipcRenderer.invoke('kit:readAudio', p),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return null; } },
  prepareStems: (projectName) => ipcRenderer.invoke('stems:prepare', projectName),
  ensureUnitDir: (host, dir) => ipcRenderer.invoke('unit:ensureDir', { host, dir }),
  removeUnitDir: (host, dir) => ipcRenderer.invoke('unit:removeDir', { host, dir }),
  fetchStems: (cfg) => ipcRenderer.invoke('stems:fetch', cfg),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
});
