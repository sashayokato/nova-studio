import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { getStore } from "@netlify/blobs";
const scrypt = promisify(scryptCb);
const store = () => getStore({ name:"nova-owner-auth", consistency:"strong" });
const USER = "Nova";
const SESSION_MS = 8 * 60 * 60 * 1000;
const cookieName = "__Host-nova-owner";
const cookie = (v, age) => `${cookieName}=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const digest = token => createHash("sha256").update(token).digest("hex");
async function hash(password, salt = randomBytes(16)) {
  const key = await scrypt(password, salt, 64);
  return { salt: salt.toString("hex"), hash: Buffer.from(key).toString("hex") };
}
async function verify(password, record) {
  try {
    const expected = Buffer.from(record.hash, "hex");
    const actual = Buffer.from(await scrypt(password, Buffer.from(record.salt, "hex"), 64));
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch { return false; }
}
function readCookie(req) {
  const values = (req.headers.get("cookie") || "").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookieName+"="));
  return values.length === 1 ? values[0].slice(cookieName.length+1) : "";
}
export async function bootstrap() {
  const db = store();
  if (await db.get("owner", {type:"json"})) return;
  const initial = process.env.NOVA_OWNER_INITIAL_PASSWORD;
  if (!initial) throw new Error("Set NOVA_OWNER_INITIAL_PASSWORD in Netlify environment variables");
  const credentials = await hash(initial);
  await db.setJSON("owner", { username:USER, ...credentials, mustChangePassword:true, createdAt:Date.now() }, { onlyIfNew:true });
}
export async function login(req) {
  const body = await req.json().catch(()=>null);
  if (!body || body.username !== USER || typeof body.password !== "string" || body.password.length > 256) return Response.json({error:"Неверный логин или пароль."},{status:401});
  const db=store(), owner=await db.get("owner",{type:"json"});
  if (!owner || !(await verify(body.password,owner))) return Response.json({error:"Неверный логин или пароль."},{status:401});
  const token=randomBytes(32).toString("base64url"), expires=Date.now()+SESSION_MS;
  await db.setJSON("session:"+digest(token),{expires});
  return Response.json({ok:true,mustChangePassword:!!owner.mustChangePassword},{headers:{"Cache-Control":"no-store","Set-Cookie":cookie(token,SESSION_MS/1000)}});
}
export async function current(req) {
  const token=readCookie(req);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const db=store(), session=await db.get("session:"+digest(token),{type:"json"});
  if (!session || session.expires<Date.now()) return null;
  const owner=await db.get("owner",{type:"json"});
  return owner ? {username:USER,mustChangePassword:!!owner.mustChangePassword} : null;
}
export async function changePassword(req) {
  const token=readCookie(req), db=store();
  if (!token) return Response.json({error:"Требуется вход."},{status:401});
  const session=await db.get("session:"+digest(token),{type:"json"});
  if (!session || session.expires<Date.now()) return Response.json({error:"Сеанс завершён."},{status:401});
  const body=await req.json().catch(()=>null);
  if (!body || typeof body.currentPassword!=="string" || typeof body.newPassword!=="string" || body.newPassword.length<12 || body.newPassword.length>256) return Response.json({error:"Новый пароль должен содержать не менее 12 символов."},{status:400});
  const owner=await db.get("owner",{type:"json"});
  if (!owner || !(await verify(body.currentPassword,owner))) return Response.json({error:"Текущий пароль неверен."},{status:400});
  const credentials=await hash(body.newPassword);
  await db.setJSON("owner",{username:USER,...credentials,mustChangePassword:false,createdAt:owner.createdAt,updatedAt:Date.now()});
  const { blobs=[] } = await db.list({ prefix:"session:" });
  await Promise.all(blobs.map(({key})=>db.delete(key)));
  const nextToken=randomBytes(32).toString("base64url"), expires=Date.now()+SESSION_MS;
  await db.setJSON("session:"+digest(nextToken),{expires});
  return Response.json({ok:true},{headers:{"Cache-Control":"no-store","Set-Cookie":cookie(nextToken,SESSION_MS/1000)}});
}
export async function logout(req) {
  const token=readCookie(req);
  if(token) await store().delete("session:"+digest(token));
  return Response.json({ok:true},{headers:{"Set-Cookie":cookie("",0),"Cache-Control":"no-store"}});
}
