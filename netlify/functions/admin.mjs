import { getStore } from "@netlify/blobs";

const store = getStore({ name: "nova-studio-data", consistency: "strong" });
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const authorized = req => {
  const token = process.env.ADMIN_TOKEN;
  return !!token && req.headers.get("authorization") === `Bearer ${token}`;
};

export default async (req) => {
  if (!authorized(req)) return json({error:"Нет доступа. Проверь ADMIN_TOKEN в Netlify."},401);
  if (req.method === "GET") {
    const [reviewKeys, orderKeys] = await Promise.all([
      store.list({prefix:"reviews/"}), store.list({prefix:"orders/"})
    ]);
    const [reviews, orders] = await Promise.all([
      Promise.all(reviewKeys.blobs.map(b=>store.get(b.key,{type:"json"}))),
      Promise.all(orderKeys.blobs.map(b=>store.get(b.key,{type:"json"})))
    ]);
    return json({
      reviews: reviews.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
      orders: orders.filter(Boolean).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
    });
  }
  if (req.method !== "POST") return json({error:"Method not allowed"},405);
  let body; try { body=await req.json(); } catch { return json({error:"Некорректный запрос"},400); }
  const id=String(body.id||"").replace(/[^a-f0-9-]/gi,"");
  if (!id) return json({error:"Не указан ID"},400);
  if (body.action === "approve" || body.action === "hide") {
    const key=`reviews/${id}`, item=await store.get(key,{type:"json"});
    if (!item) return json({error:"Отзыв не найден"},404);
    item.status=body.action==="approve"?"approved":"hidden";
    await store.setJSON(key,item);
    return json({ok:true});
  }
  if (body.action === "delete-review" || body.action === "delete-order") {
    await store.delete(`${body.action==="delete-review"?"reviews":"orders"}/${id}`);
    return json({ok:true});
  }
  if (body.action === "order-done" || body.action === "order-new") {
    const key=`orders/${id}`, item=await store.get(key,{type:"json"});
    if (!item) return json({error:"Заявка не найдена"},404);
    item.status=body.action==="order-done"?"done":"new";
    await store.setJSON(key,item);
    return json({ok:true});
  }
  return json({error:"Неизвестное действие"},400);
};
