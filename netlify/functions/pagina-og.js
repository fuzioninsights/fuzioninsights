// Links DIRETOS com capa: /artigo/<slug> e /comunidade/<peticao|votacao|post>/<id>
// Devolve a própria página do site (o mesmo HTML de sempre) com título, resumo e imagem Open Graph já no <head>,
// então WhatsApp, Facebook, X, LinkedIn e Telegram mostram a capa mesmo quando a pessoa copia o endereço da barra.
// A resposta fica em cache na CDN do Netlify (10 min), então quase não gasta créditos.
// Se qualquer coisa falhar, entrega a página normal, sem as tags: o site nunca deixa de abrir.
const DB = 'https://fuzion-insights-default-rtdb.firebaseio.com';
const KEY = process.env.FB_API_KEY || 'AIzaSyCwWE9YtckCT--utTkRJAqxk1_HWu0EJlM';
const SITE = () => (process.env.URL || 'https://fuzioninsights.netlify.app').replace(/\/$/, '');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const slugify = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
function slugFromTitle(t) { let s = slugify(t); if (s.length > 60) { s = s.slice(0, 60); const k = s.lastIndexOf('-'); if (k > 25) s = s.slice(0, k); } return s.replace(/-+$/, '') || 'artigo'; }
const getJSON = async url => { try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch (e) { return null; } };
let cache = { t: '', exp: 0 };
async function adminToken() {
  if (cache.t && Date.now() < cache.exp) return cache.t;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: process.env.FB_ADMIN_EMAIL, password: process.env.FB_ADMIN_PASSWORD, returnSecureToken: true }) });
  const d = await r.json(); if (!d.idToken) throw new Error('auth'); cache = { t: d.idToken, exp: Date.now() + 50 * 60 * 1000 }; return d.idToken;
}

async function meta(q) {
  const S = SITE();
  if (q.kind === 'artigo') {
    let slug = ''; try { slug = decodeURIComponent(String(q.slug || '').split('/')[0]); } catch (e) {}
    if (!slug) return null;
    const L = await getJSON(`${DB}/lista.json`); if (!L || L.error) return null;
    const k = Object.keys(L).find(x => { const it = L[x]; return it && typeof it === 'object' && it.title && (it.slug || slugFromTitle(it.title)) === slug; });
    if (!k) return null;
    const it = L[k], kk = encodeURIComponent(k);
    const [desc, exc, shallow, ogv] = await Promise.all([getJSON(`${DB}/artigos/${kk}/description.json`), getJSON(`${DB}/artigos/${kk}/excerpt.json`), getJSON(`${DB}/artigos/${kk}.json?shallow=true`), getJSON(`${DB}/artigos/${kk}/ogv.json`)]);
    const temImg = !!(shallow && (shallow.image || shallow.og));
    return { type: 'article', title: it.title, desc: cut(desc || exc || 'Análise publicada pela Fuzion Insights.', 200), url: `${S}/artigo/${encodeURIComponent(slug)}`, img: temImg ? `${S}/img/${encodeURIComponent(it.id)}.jpg?v=${ogv || 1}&k=${kk}` : `${S}/og-default.jpg`, big: true, wh: true };
  }
  const tipo = String(q.tipo || ''), id = String(q.id || '');
  if (!['peticao', 'votacao', 'post'].includes(tipo) || !/^[0-9a-z]{9,14}$/.test(id)) return null;
  const it = await getJSON(`${DB}/comunidade/${tipo}/${id}.json?auth=${await adminToken()}`); if (!it || it.error) return null;
  const por = it.autor ? ` · por ${it.autor}` : '';
  let title, desc;
  if (tipo === 'peticao') { title = `Petição: ${it.titulo}`; desc = `${it.n || 0} de ${it.meta || 100} assinaturas. ${cut(it.texto, 170)}`; }
  else if (tipo === 'votacao') { title = `Votação: ${it.titulo}`; desc = `Participe e vote${it.opcoes ? ': ' + Object.values(it.opcoes).join(' · ') : ''}`; }
  else { title = `Publicação${por}`; desc = cut(it.texto, 200); }
  return { type: 'article', title, desc, url: `${S}/comunidade/${tipo}/${id}`, img: it.img ? `${S}/ci/${id}.jpg?v=${it.ed || it.t || 1}` : `${S}/og-default.jpg`, big: true, wh: !it.img };
}

const tags = m => `<title>${esc(m.title)} | Fuzion Insights</title><meta name="description" content="${esc(m.desc)}"><link rel="canonical" href="${esc(m.url)}">
<meta property="og:site_name" content="Fuzion Insights"><meta property="og:locale" content="pt_BR"><meta property="og:type" content="${m.type}"><meta property="og:url" content="${esc(m.url)}"><meta property="og:title" content="${esc(m.title)}"><meta property="og:description" content="${esc(m.desc)}">
<meta property="og:image" content="${esc(m.img)}"><meta property="og:image:type" content="image/jpeg">${m.wh ? '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' : ''}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(m.title)}"><meta name="twitter:description" content="${esc(m.desc)}"><meta name="twitter:image" content="${esc(m.img)}">`;

exports.handler = async (event) => {
  const q = event.queryStringParameters || {}, S = SITE();
  const pagina = q.kind === 'artigo' ? 'artigo' : 'comunidade';
  let html = '';
  try { const r = await fetch(`${S}/${pagina}.html`); if (!r.ok) throw new Error('static'); html = await r.text(); }
  catch (e) { return { statusCode: 302, headers: { Location: pagina === 'artigo' ? `${S}/` : `${S}/comunidade` } }; }
  let out = html, cacheCtl = 'public, s-maxage=60';
  try {
    const m = await meta(q);
    if (m) {
      out = html.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description)"[^>]*>\s*/gi, '').replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '').replace('</head>', tags(m) + '\n</head>');
      cacheCtl = 'public, s-maxage=600, stale-while-revalidate=86400';
    }
  } catch (e) {}
  return { statusCode: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', 'netlify-cdn-cache-control': cacheCtl }, body: out };
};
