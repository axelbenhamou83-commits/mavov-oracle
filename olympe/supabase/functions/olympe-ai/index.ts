import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://olympe-mavov.netlify.app",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const tools = [
  { type: "function", function: { name: "list_services", description: "Consulter la liste des prestations et leurs tarifs. À utiliser seulement si la demande porte sur les prestations.", parameters: { type: "object", properties: {}, additionalProperties: false } } },
  { type: "function", function: { name: "create_service", description: "Proposer la création d'une prestation. Ne jamais inventer un prix ou une durée : demander les informations manquantes.", parameters: { type: "object", properties: { name: { type: "string" }, price: { type: "number" }, duration_minutes: { type: "integer" }, description: { type: "string" }, keywords: { type: "array", items: { type: "string" } }, active: { type: "boolean" } }, required: ["name", "price", "duration_minutes", "description"], additionalProperties: false } } },
  { type: "function", function: { name: "update_service", description: "Proposer la modification d'une prestation existante. Consulter la liste avant si l'identifiant est inconnu.", parameters: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, price: { type: "number" }, duration_minutes: { type: "integer" }, description: { type: "string" }, keywords: { type: "array", items: { type: "string" } }, active: { type: "boolean" } }, required: ["id"], additionalProperties: false } } },
  { type: "function", function: { name: "update_visual_edit", description: "Proposer une modification d'un élément du site déjà présent dans l'éditeur visuel. Il faut un selector existant ; ne pas inventer de sélecteur.", parameters: { type: "object", properties: { selector: { type: "string" }, text: { type: "string" }, src: { type: "string" }, href: { type: "string" }, label: { type: "string" } }, required: ["selector"], additionalProperties: false } } }
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  const origin = req.headers.get("origin") || "";
  if (origin && origin !== "https://olympe-mavov.netlify.app") return json({ error: "Origine non autorisée." }, 403);

  try {
    const auth = req.headers.get("Authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Connexion requise." }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const publicKey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const groqKey = Deno.env.get("GROQ_API_KEY");
    if (!url || !publicKey) return json({ error: "Configuration Supabase manquante." }, 500);

    const db = createClient(url, publicKey, {
      auth: { persistSession: false },
      global: { headers: { Authorization: "Bearer " + token } }
    });
    const { data: userData, error: userError } = await db.auth.getUser();
    if (userError || !userData.user) return json({ error: "Session invalide." }, 401);
    const { data: admin, error: adminError } = await db.from("admin_users").select("user_id").eq("user_id", userData.user.id).maybeSingle();
    if (adminError || !admin) return json({ error: "Accès administrateur refusé." }, 403);

    const body = await req.json();
    if (body.mode === "execute") {
      const action = body.action || {};
      let result: unknown;
      if (action.name === "create_service") {
        const a = action.arguments || {};
        const name = String(a.name || "").trim();
        const description = String(a.description || "").trim();
        const price = Number(a.price);
        const duration = Number(a.duration_minutes);
        if (!name || !description || !Number.isFinite(price) || price < 0 || !Number.isInteger(duration) || duration < 1) return json({ error: "Informations de prestation invalides." }, 400);
        const { data: existing } = await db.from("services").select("sort_order").order("sort_order", { ascending: false }).limit(1);
        const payload = { name, price, duration_minutes: duration, description, keywords: Array.isArray(a.keywords) ? a.keywords.slice(0, 8).map((x: unknown) => String(x).slice(0, 60)) : [], active: a.active !== false, sort_order: (Number(existing?.[0]?.sort_order) || 0) + 10 };
        const { data, error } = await db.from("services").insert(payload).select("id,name,price,duration_minutes,active").single();
        if (error) throw error;
        result = data;
      } else if (action.name === "update_service") {
        const a = action.arguments || {};
        const id = String(a.id || "");
        const allowed = ["name", "price", "duration_minutes", "description", "keywords", "active"];
        const patch: Record<string, unknown> = {};
        for (const key of allowed) if (a[key] !== undefined) patch[key] = a[key];
        if (!id || !Object.keys(patch).length) return json({ error: "Modification invalide." }, 400);
        if (patch.name !== undefined && !String(patch.name).trim()) return json({ error: "Le nom ne peut pas être vide." }, 400);
        if (patch.price !== undefined && (!Number.isFinite(Number(patch.price)) || Number(patch.price) < 0)) return json({ error: "Prix invalide." }, 400);
        if (patch.duration_minutes !== undefined && (!Number.isInteger(Number(patch.duration_minutes)) || Number(patch.duration_minutes) < 1)) return json({ error: "Durée invalide." }, 400);
        patch.updated_at = new Date().toISOString();
        const { data, error } = await db.from("services").update(patch).eq("id", id).select("id,name,price,duration_minutes,active").single();
        if (error) throw error;
        result = data;
      } else if (action.name === "update_visual_edit") {
        const a = action.arguments || {};
        const selector = String(a.selector || "").slice(0, 300);
        if (!selector) return json({ error: "Sélecteur manquant." }, 400);
        const { data: row, error: readError } = await db.from("site_content").select("content_value").eq("content_key", "visual_edits").maybeSingle();
        if (readError) throw readError;
        const edits = Array.isArray(row?.content_value) ? row.content_value : [];
        const idx = edits.findIndex((x: any) => x.selector === selector);
        if (idx < 0) return json({ error: "Cet élément n'a pas encore été enregistré dans l'éditeur visuel. Sélectionne-le une première fois dans l'aperçu." }, 404);
        const next = { ...edits[idx] };
        for (const key of ["text", "src", "href", "label"]) if (a[key] !== undefined) next[key] = String(a[key]).slice(0, 4000);
        edits[idx] = next;
        const { error } = await db.from("site_content").upsert({ content_key: "visual_edits", content_value: edits, updated_by: userData.user.id, updated_at: new Date().toISOString() });
        if (error) throw error;
        result = { selector, label: next.label || selector };
      } else {
        return json({ error: "Action non autorisée." }, 400);
      }
      await db.from("activity_log").insert({ actor_id: userData.user.id, action: "ai_" + action.name, entity_type: action.name, entity_id: (result as any)?.id || null, details: { via: "olympe-ai" } });
      return json({ ok: true, result });
    }

    if (!groqKey) return json({ error: "La clé GROQ_API_KEY n'est pas encore configurée dans Supabase." }, 503);
    const message = String(body.message || "").trim().slice(0, 1600);
    if (!message) return json({ error: "Écris une demande." }, 400);
    const history = Array.isArray(body.history) ? body.history.slice(-4).map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 700) })) : [];
    const complex = message.length > 500 || /(refonte|architecture|plusieurs pages|restructur|design complet|stratégie|complexe)/i.test(message);
    const model = complex ? "openai/gpt-oss-120b" : "openai/gpt-oss-20b";
    let serviceContext = "";
    if (/(modifier|change|changer|mettre|augmenter|baisser|passer|corriger|prix|tarif|description|durée|prestation)/i.test(message)) {
      const { data: serviceRows, error: serviceError } = await db.from("services").select("id,name,price,duration_minutes,active").order("sort_order").limit(30);
      if (serviceError) throw serviceError;
      serviceContext = "\\n\\nPrestations existantes (référence fiable pour leurs identifiants) : " + JSON.stringify(serviceRows || []);
    }
    const system = "Tu es l'assistant intégré d'Olympe, l'administration du site L'Oracle de l'Apollonienne. Réponds en français, brièvement. Tu aides les deux administrateurs autorisés. Pour une action sur le site, utilise uniquement les fonctions disponibles afin de préparer une proposition ; ne prétends jamais qu'elle est exécutée. Ne propose jamais de suppression ni de modification de réservation ou de compte. Pour créer une prestation, demande les champs manquants. Pour modifier une prestation existante, utilise d'abord la liste des prestations fournie dans le contexte pour retrouver son identifiant exact ; si le nom correspond clairement, appelle update_service avec cet identifiant et uniquement les champs demandés. N'exige jamais de l'utilisateur un ID lorsqu'une prestation correspondante est identifiable. Si plusieurs prestations correspondent, demande une précision. Si aucune ne correspond, explique-le et ne propose pas de modification. Pour modifier un élément visuel, exige un sélecteur déjà existant ; sinon explique qu'il faut d'abord le sélectionner dans l'éditeur visuel. Aucune action n'est appliquée sans validation explicite de l'utilisateur." + serviceContext;
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + groqKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, messages: [{ role: "system", content: system }, ...history, { role: "user", content: message }],
        tools, tool_choice: "auto", temperature: 0.2, max_completion_tokens: 500,
        reasoning_effort: "low"
      })
    });
    const data = await response.json();
    if (!response.ok) return json({ error: data?.error?.message || "Erreur du service IA." }, 502);
    const choice = data.choices?.[0]?.message;
    const call = choice?.tool_calls?.[0];
    if (call) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { return json({ error: "L'IA a renvoyé une proposition illisible." }, 502); }
      if (call.function.name === "list_services") {
        const { data: services, error } = await db.from("services").select("id,name,price,duration_minutes,description,active").order("sort_order").limit(30);
        if (error) throw error;
        return json({ reply: "Voici les prestations enregistrées.", info: services, model });
      }
      return json({ reply: "Voici la modification que je te propose. Rien ne sera changé avant ta validation.", proposal: { name: call.function.name, arguments: args }, model });
    }
    return json({ reply: String(choice?.content || "Je n'ai pas réussi à formuler une réponse.").slice(0, 1800), model });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erreur inattendue." }, 500);
  }
});