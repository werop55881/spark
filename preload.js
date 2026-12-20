const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  version: () => ipcRenderer.invoke('app:version'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  testConnection: () => ipcRenderer.invoke('config:test'),
  generate: (options) => ipcRenderer.invoke('ideas:generate', options),
  reroll: (payload) => ipcRenderer.invoke('ideas:reroll', payload),
  onIdea: (cb) => {
    ipcRenderer.on('ideas:idea', (_e, data) => cb(data));
  },
  history: {
    list: () => ipcRenderer.invoke('history:list'),
    delete: (id) => ipcRenderer.invoke('history:delete', id),
    clear: () => ipcRenderer.invoke('history:clear'),
    toggleFavorite: (payload) => ipcRenderer.invoke('history:toggle-favorite', payload)
  },
  saveExport: (payload) => ipcRenderer.invoke('export:save', payload),
  showContextMenu: (payload) => ipcRenderer.invoke('menu:show', payload),
  onMenuAction: (cb) => {
    ipcRenderer.on('menu:action', (_e, data) => cb(data));
  },
  openLink: (url) => ipcRenderer.invoke('link:open', url)
});
