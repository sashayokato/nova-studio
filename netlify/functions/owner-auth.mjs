import { bootstrap, login, current, changePassword, logout } from "../lib/owner-auth.mjs";
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
const limit= new Map();
function throttled(req) {
  const key=req.headers.get("x-nf-client-connection-ip") || "unknown";
  const now=Date.now(), row=limit.get(key);
  if(row && now<row.until && row.count>=10) return true;
  if(!row || now>=row.until) limit.set(key,{count:1,until:now+60000}); else row.count++;
  if(limit.size>5000) for(const [k,v] of limit) if(v.until<now) limit.delete(k);
  return false;
}
export default async req=>{
  try {
    await bootstrap();
    const origin=req.headers.get("origin");
    if (req.method==="POST" && origin!=="https://novastudion.netlify.app") return json({error:"Запрос отклонён."},403);
    const action=new URL(req.url).searchParams.get("action");
    if(req.method==="POST" && action==="login") {
      if(throttled(req)) return json({error:"Слишком много попыток. Подождите минуту."},429);
      return await login(req);
    }
    if(req.method==="POST" && action==="logout") return await logout(req);
    if(req.method==="POST" && action==="change-password") return await changePassword(req);
    if(req.method==="GET" && action==="me") {
      const user=await current(req);
      return user ? json({user}) : json({error:"Требуется вход."},401);
    }
    return json({error:"Метод или действие не поддерживается."},405);
  } catch(error) {
    console.error("NOVA owner auth error",error?.message);
    return json({error:"Сервис авторизации временно недоступен."},503);
  }
};
