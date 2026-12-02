// Durable local working data, with an atomic read-modify-write for each queued item.
export class LocalDB{
  constructor(name='keeper-local-first-v1'){this.name=name;}
  open(){return this.promise??=new Promise((resolve,reject)=>{const r=indexedDB.open(this.name,2);r.onupgradeneeded=()=>{const s=r.result.objectStoreNames.contains('records')?r.transaction.objectStore('records'):r.result.createObjectStore('records',{keyPath:'key'});if(!s.indexNames.contains('pending'))s.createIndex('pending','pending');if(!s.indexNames.contains('conflicting'))s.createIndex('conflicting','conflicting');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
  async get(key){const d=await this.open();return new Promise((resolve,reject)=>{const tx=d.transaction('records'),r=tx.objectStore('records').get(key);tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);});}
  async all(prefix=''){const d=await this.open();return new Promise((resolve,reject)=>{const tx=d.transaction('records'),r=tx.objectStore('records').getAll(prefix?IDBKeyRange.bound(prefix,prefix+'\uffff'):undefined);tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);});}
  async dirty(){const d=await this.open();return new Promise((resolve,reject)=>{const tx=d.transaction('records'),r=tx.objectStore('records').index('pending').getAll('yes');tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);});}
  async count(index){const d=await this.open();return new Promise((resolve,reject)=>{const tx=d.transaction('records'),r=tx.objectStore('records').index(index).count('yes');tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);});}
  async keys(index){const d=await this.open();return new Promise((resolve,reject)=>{const tx=d.transaction('records'),r=tx.objectStore('records').index(index).getAllKeys('yes');tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);});}
  async replace(entries, expected=[]){
    const db=await this.open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('records','readwrite'),store=tx.objectStore('records');
      let changed=false;
      function write(){
        if(changed){tx.abort();return;}
        for(const [key,value] of entries){
          if(value===undefined)store.delete(key);
          else store.put({...value,key,pending:value.dirty?'yes':'no',conflicting:value.conflict?'yes':'no'});
        }
      }
      if(!expected.length)write();
      else {
        let remaining=expected.length;
        for(const [key,seq,revision] of expected){
          const read=store.get(key);
          read.onsuccess=()=>{
            if(read.result?.seq!==seq||read.result?.revision!==revision)changed=true;
            if(!--remaining)write();
          };
        }
      }
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(changed?Error('本机资料刚刚有修改，请重新核对后再操作。'):tx.error||Error('本机保存失败。'));
    });
  }
  async mutate(key,fn){const d=await this.open();return new Promise((resolve,reject)=>{const tx=d.transaction('records','readwrite'),s=tx.objectStore('records'),r=s.get(key);let value;r.onsuccess=()=>{try{value=fn(r.result);if(value===undefined)s.delete(key);else s.put({...value,key,pending:value.dirty?'yes':'no',conflicting:value.conflict?'yes':'no'});}catch(e){tx.abort();reject(e);}};tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error||Error('本机保存失败。'));tx.onerror=()=>reject(tx.error);});}
  put(key,value){return this.mutate(key,()=>value);}
}
