// Deux stockages, même interface : « essai » (ce téléphone seulement) et « partagé » (Firebase).
export const COLLS=['tx','charges','goals','caps','cats','trash'];
export const emptyState=()=>({tx:new Map(),charges:new Map(),goals:new Map(),caps:new Map(),cats:new Map(),trash:new Map(),settings:{}});

export async function localStore(onChange,memoryOnly){
  const state=emptyState(), photos=new Map(); let db=null;
  if(!memoryOnly) try{
    db=await new Promise((ok,ko)=>{const r=indexedDB.open('budget-foyer',1);r.onupgradeneeded=()=>r.result.createObjectStore('docs');r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error);});
    await new Promise((ok,ko)=>{const r=db.transaction('docs').objectStore('docs').openCursor();
      r.onerror=()=>ko(r.error);
      r.onsuccess=()=>{const c=r.result;if(!c)return ok();const[k,id]=c.key.split('/');
        if(k==='settings')state.settings=c.value;else if(state[k])state[k].set(id,c.value);c.continue();};});
    navigator.storage?.persist?.();
  }catch(e){db=null;}
  const write=(key,v)=>{if(!db)return Promise.resolve();return new Promise((ok,ko)=>{const t=db.transaction('docs','readwrite'),s=t.objectStore('docs');v===null?s.delete(key):s.put(v,key);t.oncomplete=ok;t.onerror=t.onabort=()=>ko(t.error);});};
  return {state,shared:false,persistent:!!db,
    async put(c,id,o){await write(c+'/'+id,o);state[c].set(id,o);onChange();},
    async del(c,id){await write(c+'/'+id,null);state[c].delete(id);onChange();},
    async setSettings(p){const n={...state.settings,...p};await write('settings/s',n);state.settings=n;onChange();},
    async putPhoto(id,data){await write('photos/'+id,data);if(!db)photos.set(id,data);},
    async delPhoto(id){photos.delete(id);await write('photos/'+id,null);},
    async getPhoto(id){if(!db)return photos.get(id)||null;return new Promise((ok,ko)=>{const r=db.transaction('docs').objectStore('docs').get('photos/'+id);r.onsuccess=()=>ok(r.result||null);r.onerror=()=>ko(r.error);});},
  };
}
