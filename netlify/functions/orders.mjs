import { getStore } from "@netlify/blobs";

const store = getStore({ name: "nova-studio-data", consistency: "strong" });
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (v, max) => String(v ?? "").trim().slice(0, max);

export default async (req) => {
  if (req.method !== "POST") return json({error:"Method not allowed"},405);
  let body;
  try { body = await req.json(); } catch { return json({error:"Некорректный запрос"},400); }
  // Honeypot field for basic bot filtering.
  if (body.website) return json({ok:true});
  const name=clean(body.name,60), service=clean(body.service,100), details=clean(body.details,2000), budget=clean(body.budget,100);
  if (!name || !service || details.length < 5) return json({error:"Заполни имя и описание заказа."},400);
  const id=crypto.randomUUID();
  await store.setJSON(`orders/${id}`, {id,name,service,details,budget,status:"new",createdAt:new Date().toISOString()});
  return json({ok:true,id},201);
};
