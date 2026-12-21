const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  version: () => ipcRenderer.invoke('app:version'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  testConnection: () => ipcRenderer.invoke('config:test'),
  send: (payload) => ipcRenderer.invoke('chat:send', payload),
  regenerate: (payload) => ipcRenderer.invoke('chat:regenerate', payload),
  reroll: (payload) => ipcRenderer.invoke('ideas:reroll', payload),
  remix: (payload) => ipcRenderer.invoke('ideas:remix', payload),
  develop: (payload) => ipcRenderer.invoke('ideas:develop', payload),
  prototype: (payload) => ipcRenderer.invoke('ideas:prototype', payload),
  storyboard: (payload) => ipcRenderer.invoke('ideas:storyboard', payload),
  judge: (payload) => ipcRenderer.invoke('ideas:judge', payload),
  refinePrototype: (payload) => ipcRenderer.invoke('ideas:refine-prototype', payload),
  openPrototype: (payload) => ipcRenderer.invoke('prototype:open', payload),
  onIdea: (cb) => {
    ipcRenderer.on('ideas:idea', (_e, data) => cb(data));
  },
  history: {
    list: () => ipcRenderer.invoke('history:list'),
    delete: (id) => ipcRenderer.invoke('history:delete', id),
    restore: (entry) => ipcRenderer.invoke('history:restore', entry),
    clear: () => ipcRenderer.invoke('history:clear'),
    rename: (payload) => ipcRenderer.invoke('history:rename', payload),
    toggleFavorite: (payload) => ipcRenderer.invoke('history:toggle-favorite', payload)
  },
  getState: () => ipcRenderer.invoke('state:get'),
  setState: (patch) => ipcRenderer.invoke('state:set', patch),
  setLastChat: (id) => ipcRenderer.invoke('state:set-last-chat', id),
  cloudStatus: () => ipcRenderer.invoke('cloud:status'),
  setCloudConfig: (payload) => ipcRenderer.invoke('cloud:config', payload),
  cloudSignIn: (payload) => ipcRenderer.invoke('cloud:sign-in', payload),
  cloudSignUp: (payload) => ipcRenderer.invoke('cloud:sign-up', payload),
  cloudSignOut: () => ipcRenderer.invoke('cloud:sign-out'),
  cloudSync: () => ipcRenderer.invoke('cloud:sync'),
  board: {
    list: () => ipcRenderer.invoke('board:list'),
    add: (payload) => ipcRenderer.invoke('board:add', payload),
    update: (payload) => ipcRenderer.invoke('board:update', payload),
    delete: (id) => ipcRenderer.invoke('board:delete', id),
    restore: (item) => ipcRenderer.invoke('board:restore', item)
  },
  feedback: {
    rate: (payload) => ipcRenderer.invoke('feedback:rate', payload),
    list: () => ipcRenderer.invoke('feedback:list')
  },
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  saveExport: (payload) => ipcRenderer.invoke('export:save', payload),
  showContextMenu: (payload) => ipcRenderer.invoke('menu:show', payload),
  onMenuAction: (cb) => {
    ipcRenderer.on('menu:action', (_e, data) => cb(data));
  }
});
