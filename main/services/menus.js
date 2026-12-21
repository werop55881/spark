// Native right-click menus for idea cards, chat entries and text fields.
const { BrowserWindow, Menu } = require('electron');

function createMenus({ ipcMain }) {
  ipcMain.handle('menu:show', (event, payload = {}) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    const send = (action, extra = {}) => {
      if (!event.sender.isDestroyed()) event.sender.send('menu:action', { action, ...extra });
    };

    let template;
    if (payload.type === 'idea') {
      const ref = { messageIndex: Number(payload.messageIndex), ideaIndex: Number(payload.ideaIndex) };
      template = [
        { label: 'Copy idea', click: () => send('copy', ref) },
        { label: 'Reroll', click: () => send('reroll', ref) },
        { label: 'Toggle favorite', click: () => send('star', ref) },
        { label: 'Like', click: () => send('like', ref) },
        { label: 'Dislike', click: () => send('dislike', ref) },
        { label: 'Pin to board', click: () => send('pin', ref) },
        { label: 'More like this', click: () => send('more', ref) }
      ];
    } else if (payload.type === 'history') {
      const id = String(payload.id);
      template = [
        { label: 'Open', click: () => send('load', { id }) },
        { label: 'Rename', click: () => send('rename', { id }) },
        { label: 'Delete', click: () => send('delete', { id }) }
      ];
    } else {
      template = [
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { type: 'separator' },
        { role: 'selectAll' }
      ];
    }
    Menu.buildFromTemplate(template).popup({ window: win });
  });
}

module.exports = { createMenus };
