if(location.protocol==='t3code:' && location.hostname==='app' && process.isMainFrame){
  const {contextBridge,ipcRenderer}=require('electron');
  contextBridge.exposeInMainWorld('subchatTree',{read:()=>ipcRenderer.invoke('local-subchat-tree')});
}
