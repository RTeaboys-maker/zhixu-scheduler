'use strict';
const {DatabaseSync}=require('node:sqlite');
const E=require('../scheduler/engine');
const {randomBytes,scrypt,createCipheriv,createDecipheriv,createHmac}=require('node:crypto');
const derive=require('node:util').promisify(scrypt);

// A viewer only unwraps the key to the latest filtered copy, never the admin key.
function viewerKey(key){
  return createHmac('sha256',key).update('zhixu:viewer:v1').digest();
}
function viewerState(state){
  const view=structuredClone(state);
  for(const t of view.tables){
    const group=E.chiefs(t);
    if(t.rules)t.rules=t.rules.flatMap(r=>r.by!=='chief'?[r]:
      t.tasks.filter(q=>E.matches(q,r,group)).map(q=>({by:'id',target:q.id,slots:r.slots})));
    delete t.backup;
    delete t.teachers;
    delete t.platform;
    for(const q of t.tasks)q.students='';
  }
  return view;
}
async function passwordKey(password,salt){
  return derive(password,salt,32,{N:65536,r:8,p:1,maxmem:96*1024*1024});
}
function seal(key,label,plain){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(label));
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
}
function unseal(key,label,blob){
  const decipher=createDecipheriv('aes-256-gcm',key,blob.subarray(0,12));
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(blob.subarray(12,28));
  return Buffer.concat([decipher.update(blob.subarray(28)),decipher.final()]);
}
async function wrap(name,role,password,key){
  const salt=randomBytes(16),secret=await passwordKey(password,salt);
  try{return {name,role,salt,wrapped:seal(secret,JSON.stringify([name,role]),key)}}
  finally{secret.fill(0)}
}
function storage(file){
  const db=new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    PRAGMA trusted_schema=OFF;
    PRAGMA secure_delete=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS platform_import(
      hash TEXT PRIMARY KEY, payload BLOB
    ) STRICT;
    CREATE TABLE IF NOT EXISTS accounts(
      name TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('admin','viewer')),
      salt BLOB NOT NULL, wrapped BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS revisions(
      version INTEGER PRIMARY KEY, saved INTEGER NOT NULL, payload BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS viewer_copy(
      version INTEGER PRIMARY KEY REFERENCES revisions(version), payload BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS events(
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL,
      action TEXT NOT NULL, version INTEGER NOT NULL
    ) STRICT;
  `);
  const sql=s=>db.prepare(s);
  const version=()=>sql('SELECT coalesce(max(version),0) AS n FROM revisions').get().n;
  const log=(actor,action)=>sql('INSERT INTO events(at,actor,action,version) VALUES(?,?,?,?)').run(Date.now(),actor,action,version());
  function tx(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function insert({name,role,salt,wrapped}){
    sql('INSERT INTO accounts VALUES(?,?,?,?)').run(name,role,salt,wrapped);
  }
  function snapshot(key,ver,state){
    const data=seal(key,'zhixu:v1:'+ver,Buffer.from(JSON.stringify(state)));
    sql('INSERT INTO revisions VALUES(?,?,?)').run(ver,Date.now(),data);
    const limited=viewerKey(key);
    try{
      const copy=seal(limited,'zhixu:viewer:v1:'+ver,Buffer.from(JSON.stringify(viewerState(state))));
      sql('DELETE FROM viewer_copy').run();
      sql('INSERT INTO viewer_copy VALUES(?,?)').run(ver,copy);
    }finally{limited.fill(0)}
    sql('DELETE FROM revisions WHERE version <= ?').run(ver-10);
  }
  const find=name=>sql('SELECT * FROM accounts WHERE name=?').get(name);
  return {
    version,log,find,
    async verify(name,password){
      const a=find(name),secret=await passwordKey(password,a?.salt||randomBytes(16));
      try{
        if(!a||!Buffer.from(a.wrapped).equals(find(name)?.wrapped||Buffer.alloc(0)))return null;
        const key=unseal(secret,JSON.stringify([name,a.role]),a.wrapped);
        return {name,role:a.role,key};
      }catch{return null}finally{secret.fill(0)}
    },
    setup(user,key,state){
      return tx(()=>{
        if(version()||sql('SELECT 1 FROM accounts').get())return false;
        insert(user);snapshot(key,1,state);log(user.name,'创建管理员');return true;
      });
    },
    add(actor,user){
      return tx(()=>{
        if(find(user.name))return false;
        insert(user);log(actor,'添加只读账号 '+user.name);return true;
      });
    },
    remove(actor,name){
      return tx(()=>{
        if(!sql("DELETE FROM accounts WHERE name=? AND role='viewer'").run(name).changes)return false;
        log(actor,'撤销只读账号 '+name);return true;
      });
    },
    changePassword(user){
      tx(()=>{
        sql('UPDATE accounts SET salt=?,wrapped=? WHERE name=?').run(user.salt,user.wrapped,user.name);
        log(user.name,'修改密码');
      });
    },
    read(key,v=version()){
      const row=sql('SELECT payload FROM revisions WHERE version=?').get(v);
      if(!row)return null;
      return E.upgradeReading(E.upgradeChiefs(JSON.parse(unseal(key,'zhixu:v1:'+v,row.payload).toString())));
    },
    readViewer(key,v){
      const row=sql('SELECT payload FROM viewer_copy WHERE version=?').get(v);
      if(!row)throw Error('缺少只读课表');
      return JSON.parse(unseal(key,'zhixu:viewer:v1:'+v,row.payload).toString());
    },
    enqueue(hash,payload){
      if(!version())throw Error('请先设置管理员');
      return sql('INSERT OR IGNORE INTO platform_import VALUES(?,?)').run(hash,payload).changes;
    },
    pending(){return sql('SELECT hash,payload FROM platform_import WHERE payload IS NOT NULL ORDER BY rowid LIMIT 1').get()},
    save(actor,key,expected,state,action='保存课表',importHash){
      return tx(()=>{
        if(version()!==expected)return false;
        if(importHash&&!sql('UPDATE platform_import SET payload=NULL WHERE hash=? AND payload IS NOT NULL').run(importHash).changes)return false;
        snapshot(key,expected+1,state);log(actor,action);return true;
      });
    },
    history(){
      return {
        accounts:sql('SELECT name,role FROM accounts ORDER BY name').all(),
        versions:sql('SELECT version,saved FROM revisions ORDER BY version DESC').all(),
        events:sql('SELECT at,actor,action,version FROM events ORDER BY id DESC LIMIT 30').all()
      };
    },
    close(){db.close()}
  };
}
module.exports={storage,wrap,viewerKey};
