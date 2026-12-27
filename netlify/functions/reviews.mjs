import { getStore } from "@netlify/blobs";

const store = getStore({ name: "nova-studio-data", consistency: "strong" });
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (v, max) => String(v ?? "").trim().slice(0, max);

export default async (req) => {
  if (req.method === "GET") {
    const { blobs } = await store.list({ prefix: "reviews/" });
    const rows = await Promise.all(blobs.map(async b => store.get(b.key, { type: "json" })));
    return json(rows.filter(r => r && r.status === "approved")
      .sort((a,b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100)
      .map(({name, rating, text, date}) => ({name, rating, text, date})));
  }
  if (req.method !== "POST") return json({error:"Method not allowed"},405);
  let body;
  try { body = await req.json(); } catch { return json({error:"Некорректный запрос"},400); }
  const name = clean(body.name, 40), text = clean(body.text, 600), rating = Number(body.rating);
  if (!name || text.length < 4 || !Number.isInteger(rating) || rating < 1 || rating > 5)
    return json({error:"Проверь имя, отзыв и оценку."},400);
  const id = crypto.randomUUID();
  const date = new Date().toLocaleDateString("ru-RU");
  await store.setJSON(`reviews/${id}`, {id,name,text,rating,date,status:"pending",createdAt:new Date().toISOString()});
  return json({ok:true,message:"Отзыв отправлен на модерацию."},201);
};
