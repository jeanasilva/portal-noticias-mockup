// Função serverless da Vercel: busca RSS no servidor (sem CORS no navegador)
// e devolve JSON normalizado: título, resumo, link, fonte, data, imagem, editoria.
const SOURCES = [
  { name: 'Agência Brasil', urls: [
    'https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml',
    'https://agenciabrasil.ebc.com.br/feed/'
  ]},
  { name: 'G1 Amazonas', urls: [
    'https://g1.globo.com/rss/g1/amazonas/',
    'https://g1.globo.com/rss/g1/'
  ]},
  { name: 'CNN Brasil', urls: [
    'https://www.cnnbrasil.com.br/feed/',
    'https://www.cnnbrasil.com.br/rss'
  ]}
];

function decode(s = '') {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
function strip(s = '') {
  return decode(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
function tag(block, name) {
  const m = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'));
  return m ? m[1].trim() : '';
}
function categorize(text) {
  const t = text.toLowerCase();
  if (/manaus|amazonas|amazônia|rio negro|zona franca/.test(t)) return 'Amazonas';
  if (/polícia|policial|crime|prisão|preso|operação|homicídio|tráfico/.test(t)) return 'Policial';
  if (/concurso|edital|vagas|inscrições|enem|vestibular/.test(t)) return 'Concursos';
  if (/futebol|esporte|campeonato|jogo|atleta|olimp/.test(t)) return 'Esporte';
  if (/famoso|novela|televisão|show|festival|cinema|música|ator|atriz/.test(t)) return 'Famosos & TV';
  if (/economia|dólar|inflação|mercado|bolsa|emprego|indústria/.test(t)) return 'Economia';
  if (/presidente|congresso|senado|câmara|governo|eleição|ministro|política/.test(t)) return 'Política';
  return 'Brasil';
}
function parse(xml, source) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks.slice(0, 14)) {
    const title = strip(tag(b, 'title'));
    let link = strip(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href=["']([^"']+)["']/i); link = m ? m[1] : ''; }
    const rawDesc = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded');
    let summary = strip(rawDesc);
    if (summary.length > 220) summary = summary.slice(0, 217).trim() + '…';
    const dateRaw = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
    const date = dateRaw ? new Date(dateRaw) : null;
    let image = '';
    const im = b.match(/<media:(?:content|thumbnail)[^>]*url=["']([^"']+)["']/i)
      || b.match(/<enclosure[^>]*url=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i)
      || decode(rawDesc).match(/<img[^>]*src=["']([^"']+)["']/i);
    if (im) image = decode(im[1]);
    if (title && link) items.push({
      title, summary, link, source,
      date: date && !isNaN(date) ? date.toISOString() : null,
      image, category: categorize(title + ' ' + summary)
    });
  }
  return items;
}
async function fetchSource(src) {
  let lastError = '';
  for (const url of src.urls) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch(url, { signal: ctrl.signal, headers: {
        'user-agent': 'Mozilla/5.0 (compatible; PortalNoticiasMockup/1.0; +https://portal-noticias-mockup.vercel.app)',
        accept: 'application/rss+xml, application/xml, text/xml, */*'
      }});
      clearTimeout(timer);
      if (!r.ok) { lastError = 'HTTP ' + r.status; continue; }
      const xml = await r.text();
      const items = parse(xml, src.name);
      if (items.length) return { name: src.name, ok: true, feed: url, count: items.length, items };
      lastError = 'feed sem itens reconhecíveis';
    } catch (e) { lastError = String(e && e.message || e); }
  }
  return { name: src.name, ok: false, error: lastError, count: 0, items: [] };
}
module.exports = async (req, res) => {
  const results = await Promise.all(SOURCES.map(fetchSource));
  const items = results.flatMap(r => r.items)
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    .slice(0, 36);
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).json({
    updatedAt: new Date().toISOString(),
    sources: results.map(({ name, ok, feed, count, error }) => ({ name, ok, feed, count, error })),
    items
  });
};
