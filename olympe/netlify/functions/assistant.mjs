export default async (req) => {
  const json = (statusCode, body) => new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
  if (req.method !== "POST") return json(405, { error: "Méthode non autorisée." });
  const apiKey = process.env.OPENAI_API_KEY;
  const supabaseUrl = process.env.SUPABASE_URL || "https://wjiqnaiwqtnqnayovzei.supabase.co";
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_vCSq_ZGk10YQ9KubDEUbcg_XobpqaP7";
  if (!apiKey) return json(503, { error: "L’assistant IA n’est pas encore configuré. Ajoute OPENAI_API_KEY dans les variables d’environnement Netlify." });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "Connexion requise." });
  try {
    const auth = await fetch(supabaseUrl + "/auth/v1/user", { headers: { apikey: supabaseKey, authorization: "Bearer " + token } });
    if (!auth.ok) return json(401, { error: "Session expirée. Reconnecte-toi à Olympe." });
    const user = await auth.json();
    const admin = await fetch(supabaseUrl + "/rest/v1/admin_users?select=user_id&user_id=eq." + encodeURIComponent(user.id), { headers: { apikey: supabaseKey, authorization: "Bearer " + token } });
    if (!admin.ok) return json(403, { error: "Vérification des droits administrateur impossible." });
    const admins = await admin.json();
    if (!Array.isArray(admins) || !admins.length) return json(403, { error: "Accès administrateur refusé." });
    const body = await req.json();
    const prompt = String(body.prompt || "").trim().slice(0, 3000);
    const currentText = String(body.currentText || "").slice(0, 5000);
    const target = String(body.target || "texte du site");
    if (!prompt) return json(400, { error: "La demande est vide." });
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + apiKey },
      body: JSON.stringify({
        model: "gpt-5.4-mini",
        instructions: "Tu es l’assistant éditorial d’Olympe, pour le site français L’Oracle de l’Apollonienne. Tu écris en français naturel, élégant, clair et chaleureux, avec une inspiration hellénistique subtile. Évite les clichés, les affirmations surnaturelles présentées comme des faits et les formulations commerciales agressives. Réponds uniquement par le texte proposé, sans commentaire ni guillemets. Ne prétends jamais avoir enregistré ou publié quoi que ce soit.",
        input: "Rubrique : " + target + "\nTexte actuel : " + currentText + "\nDemande : " + prompt,
        max_output_tokens: 500
      })
    });
    const result = await response.json();
    if (!response.ok) return json(502, { error: result.error?.message || "Erreur lors de la réponse du service IA." });
    const text = result.output_text || (result.output || []).flatMap(item => item.content || []).filter(part => part.type === "output_text").map(part => part.text).join("\n");
    if (!text) return json(502, { error: "L’assistant n’a pas retourné de texte exploitable." });
    return json(200, { text });
  } catch (error) {
    return json(500, { error: "Erreur interne de l’assistant : " + (error.message || "inconnue") });
  }
};
