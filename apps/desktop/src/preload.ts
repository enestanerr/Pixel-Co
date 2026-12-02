// The bridge between the workshop and the desktop app (docs/21 §4, decision 0033). It carries only the
// Connection page's update card. Nothing else of Electron or Node reaches the page: four named calls,
// each answered by the main process only for the workshop's own window. Notifications are the page's
// own (the web Notification API, shown by the system), and links go through the window's open handler.
// Built as CommonJS: a sandboxed preload cannot be a module.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktopBridge', {
  updates: {
    state: (): Promise<unknown> => ipcRenderer.invoke('updates:state'),
    check: (): Promise<unknown> => ipcRenderer.invoke('updates:check'),
    download: (): Promise<unknown> => ipcRenderer.invoke('updates:download'),
    setAuto: (on: boolean): Promise<unknown> => ipcRenderer.invoke('updates:auto', on === true),
  },
});
