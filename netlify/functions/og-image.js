// Serve a imagem de capa do artigo (guardada em base64 no Firebase) como imagem normal.
//  /img/ID       -> versão 1200x630 recortada (og:image, cartões de compartilhamento)
//  /img/ID?c=1   -> capa INTEIRA, sem recorte (cards e slider do site)
//  &k=<chave>    -> chave do artigo no Firebase (a home envia): lê direto, sem precisar de índice
// A busca por "id" exige ".indexOn": "id" nas regras; se o índice não existir (ou o Firebase recusar a consulta),
// a função procura pela lista de chaves — assim a capa aparece de qualquer jeito.
const DB = 'https://fuzion-insights-default-rtdb.firebaseio.com';
const get = async (path, q) => { const r = await fetch(`${DB}/${path}.json${q ? '?' + q : ''}`); if (!r.ok) return { error: r.status }; return r.json().catch(() => null); };
const okKey = k => /^[-\w]{10,40}$/.test(k || '');

async function achar(id, k) {
  // 1) chave enviada pela home: leitura direta de duas folhas (leve, sem índice)
  if (okKey(k)) {
    const [img, og, aid] = await Promise.all([get(`artigos/${encodeURIComponent(k)}/image`), get(`artigos/${encodeURIComponent(k)}/og`), get(`artigos/${encodeURIComponent(k)}/id`)]);
    if (aid === id || (typeof img === 'string' && !aid)) return { image: typeof img === 'string' ? img : '', og: typeof og === 'string' ? og : '' };
  }
  // 2) consulta indexada por id
  const d = await get('artigos', `orderBy=${encodeURIComponent('"id"')}&equalTo=${encodeURIComponent(JSON.stringify(id))}`);
  const a = d && !d.error ? Object.values(d)[0] : null;
  if (a) return a;
  // 3) sem índice: a própria chave pode ser o id; senão varre as chaves e compara o campo id
  const direto = await get(`artigos/${encodeURIComponent(id)}`);
  if (direto && !direto.error && typeof direto === 'object' && (direto.image || direto.og)) return direto;
  const keys = Object.keys((await get('artigos', 'shallow=true')) || {}).filter(okKey);
  for (let i = 0; i < keys.length; i += 25) {
    const lote = keys.slice(i, i + 25), ids = await Promise.all(lote.map(x => get(`artigos/${encodeURIComponent(x)}/id`)));
    const j = ids.findIndex(v => v === id);
    if (j >= 0) { const [img, og] = await Promise.all([get(`artigos/${encodeURIComponent(lote[j])}/image`), get(`artigos/${encodeURIComponent(lote[j])}/og`)]); return { image: typeof img === 'string' ? img : '', og: typeof og === 'string' ? og : '' }; }
  }
  return null;
}

exports.handler = async (event) => {
  let id = ((event.queryStringParameters || {}).id || '').trim();
  if (!id) { const m = /\/img\/([^/?#]+)/.exec(event.rawUrl || event.path || ''); try { id = m ? decodeURIComponent(m[1]) : ''; } catch (e) {} }
  id = id.replace(/\.jpg$/i, '').trim();
  let card = false, k = '';
  try { const u = new URL(event.rawUrl); const c = u.searchParams.get('c'); card = c === '1' || c === 'true'; k = u.searchParams.get('k') || ''; } catch (e) { const q = event.queryStringParameters || {}; card = q.c === '1' || q.c === 'true'; k = q.k || ''; }
  if (!id) return { statusCode: 404, body: 'Not found' };
  try {
    const a = await achar(id, k);
    const src = a && (card ? (a.image || a.og) : (a.og || a.image));
    const m = src && /^data:(image\/[\w+.-]+);base64,(.+)$/s.exec(src);
    if (!m) return { statusCode: 404, headers: { 'cache-control': 'public, max-age=0, s-maxage=60' }, body: 'Not found' };
    // a capa do site leva ?v=<versão> na URL, então pode ficar em cache por bastante tempo
    const cache = card ? 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400' : 'public, max-age=0, s-maxage=86400';
    return { statusCode: 200, isBase64Encoded: true, headers: { 'content-type': m[1], 'cache-control': cache }, body: m[2] };
  } catch (e) {
    return { statusCode: 500, body: 'Error' };
  }
};
