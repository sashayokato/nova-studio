const COOKIE="__Host-nova-owner";
const enc=new TextEncoder();
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const unhex=s=>new Uint8Array((s.match(/../g)||[]).map(x=>parseInt(x,16)));
async function digest(s){return hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));}
function cookie(request){const found=(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));return found.length===1?found[0].slice(COOKIE.length+1):"";}
async function owner(request,env){const token=cookie(request);if(!/^[a-f0-9]{64}$/.test(token))return false;const row=await env.NOVA_DB.prepare("SELECT expires_at,role FROM sessions WHERE token_hash=?").bind(await digest(token)).first();return !!row&&row.expires_at>Date.now()&&(row.role||"owner")==="owner";}
async function passwordHash(password){const salt=crypto.getRandomValues(new Uint8Array(16)),key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]),bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:100000},key,256);return{salt:hex(salt),hash:hex(bits)};}
const presets={moderator:["users.view","users.moderate","events.view","tickets.view","tickets.respond"],support:["users.view","events.view","tickets.view","tickets.respond"],analyst:["users.view","events.view","audit.view","tickets.view"]};
export async function onRequest({request,env}){try{
 if(!env.NOVA_DB)return json({error:"D1 binding missing"},503);
 if(!await owner(request,env))return json({error:"Требуется вход владельца."},401);
 await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_admins (id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT NOT NULL UNIQUE COLLATE NOCASE,display_name TEXT NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('moderator','support','analyst')),permissions TEXT NOT NULL DEFAULT '[]',active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 for(const column of ["staff_title TEXT NOT NULL DEFAULT ''","staff_rank TEXT NOT NULL DEFAULT ''","staff_unit TEXT NOT NULL DEFAULT ''","staff_note TEXT NOT NULL DEFAULT ''"])try{await env.NOVA_DB.prepare("ALTER TABLE nova_admins ADD COLUMN "+column).run();}catch{}

 if(request.method==="GET"){const rows=await env.NOVA_DB.prepare("SELECT id,username,display_name,role,permissions,active,staff_title,staff_rank,staff_unit,staff_note,created_at,updated_at FROM nova_admins ORDER BY created_at DESC").all();return json({admins:(rows.results||[]).map(a=>({...a,permissions:JSON.parse(a.permissions||"[]")})),roles:presets});}
 if(request.method!=="POST")return json({error:"Метод не поддерживается."},405);
 const url=new URL(request.url);if(request.headers.get("origin")!==url.origin)return json({error:"Запрос отклонён."},403);
 const b=await request.json().catch(()=>null);if(!b||typeof b!=="object")return json({error:"Некорректный запрос."},400);
 if(b.action==="create"){
  const username=String(b.username||"").trim(),displayName=String(b.displayName||"").trim(),role=b.role;
  if(!/^[a-zA-Z0-9_.-]{3,32}$/.test(username))return json({error:"Логин: 3–32 символа, латиница, цифры, точка, дефис или подчёркивание."},400);
  if(displayName.length<2||displayName.length>64)return json({error:"Укажи имя от 2 до 64 символов."},400);
  if(!Object.hasOwn(presets,role))return json({error:"Неизвестная роль."},400);
  if(typeof b.password!=="string"||b.password.length<12||b.password.length>128)return json({error:"Пароль должен содержать от 12 до 128 символов."},400);
  const h=await passwordHash(b.password);
  try{const result=await env.NOVA_DB.prepare("INSERT INTO nova_admins(username,display_name,salt,password_hash,role,permissions) VALUES(?,?,?,?,?,?)").bind(username,displayName,h.salt,h.hash,role,JSON.stringify(presets[role])).run();await env.NOVA_DB.prepare("CREATE TABLE IF NOT EXISTS nova_audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,platform TEXT NOT NULL,details TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();await env.NOVA_DB.prepare("INSERT INTO nova_audit_logs(action,platform,details) VALUES('admin.created','panel',?)").bind(username+" · "+role).run();return json({ok:true,id:result.meta?.last_row_id},201);}catch(e){if(String(e.message).includes("UNIQUE"))return json({error:"Такой логин уже существует."},409);throw e;}
 }
 const id=Number(b.id);if(!Number.isSafeInteger(id)||id<=0)return json({error:"Некорректный ID администратора."},400);
 const current=await env.NOVA_DB.prepare("SELECT id,username,active FROM nova_admins WHERE id=?").bind(id).first();if(!current)return json({error:"Администратор не найден."},404);
 if(b.action==="toggle"){const active=b.active===true?1:0;await env.NOVA_DB.prepare("UPDATE nova_admins SET active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(active,id).run();if(!active)await env.NOVA_DB.prepare("DELETE FROM sessions WHERE admin_id=?").bind(id).run();await env.NOVA_DB.prepare("INSERT INTO nova_audit_logs(action,platform,details) VALUES(?,?,?)").bind(active?"admin.enabled":"admin.disabled","panel",current.username).run();return json({ok:true,active:!!active});}
 if(b.action==="update-profile"){const title=String(b.staffTitle||"").trim(),rank=String(b.staffRank||"").trim(),unit=String(b.staffUnit||"").trim(),note=String(b.staffNote||"").trim();if(title.length>64||rank.length>32||unit.length>64||note.length>300)return json({error:"Проверь длину должности, ранга, подразделения или заметки."},400);await env.NOVA_DB.prepare("UPDATE nova_admins SET staff_title=?,staff_rank=?,staff_unit=?,staff_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(title,rank,unit,note,id).run();await env.NOVA_DB.prepare("INSERT INTO nova_audit_logs(action,platform,details) VALUES('admin.profile_updated','panel',?)").bind(current.username+" · "+title+" · "+rank+" · "+unit).run();return json({ok:true});}
 if(b.action==="reset-password"){if(typeof b.password!=="string"||b.password.length<12||b.password.length>128)return json({error:"Пароль должен содержать от 12 до 128 символов."},400);const h=await passwordHash(b.password);await env.NOVA_DB.prepare("UPDATE nova_admins SET salt=?,password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(h.salt,h.hash,id).run();await env.NOVA_DB.prepare("DELETE FROM sessions WHERE admin_id=?").bind(id).run();await env.NOVA_DB.prepare("INSERT INTO nova_audit_logs(action,platform,details) VALUES('admin.password_reset','panel',?)").bind(current.username).run();return json({ok:true});}
 if(b.action==="delete"){await env.NOVA_DB.prepare("DELETE FROM sessions WHERE admin_id=?").bind(id).run();await env.NOVA_DB.prepare("DELETE FROM nova_admins WHERE id=?").bind(id).run();await env.NOVA_DB.prepare("INSERT INTO nova_audit_logs(action,platform,details) VALUES('admin.deleted','panel',?)").bind(current.username).run();return json({ok:true});}
 return json({error:"Неизвестное действие."},400);
 }catch(error){console.error("NOVA admins API",error?.message);return json({error:"Не удалось выполнить операцию с администраторами."},500);}}
