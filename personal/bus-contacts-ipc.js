// bus-contacts-ipc.js — the IPC side of the conversation-authorization banner (1.3). hub-ipc.js self-registers it with one require; main.js doesn't need to touch anything.
// State and the calls to the server live in bus-contacts.js; this file just pushes changes to all windows and catches the banner's "accept · reject".
'use strict';

const { BrowserWindow, ipcMain } = require('electron');
const busContacts = require('./bus-contacts');

busContacts.onChange((items) => {
  for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('bus-contacts', { items }); } catch (_) { /* window is closing */ } }
});
ipcMain.handle('bus-contacts-get', async () => ({ items: busContacts.list() }));
ipcMain.handle('bus-contact-decide', async (_e, { key, decision } = {}) => busContacts.decide(String(key || ''), String(decision || '')));
