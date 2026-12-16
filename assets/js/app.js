/* França Maps — aplicação
 * Toda informação de rede vem de /data (ou do rascunho do painel administrativo).
 * Este arquivo só contém comportamento e apresentação.
 *
 * Desempenho: os pontos individuais são desenhados pela GPU (camada de símbolos
 * do MapLibre, com ícones gerados em canvas). Só os agrupamentos visíveis, a
 * unidade selecionada e o destaque de passagem do mouse usam elementos HTML.
 */
(() => {
  'use strict';

  /* ================= utilitários ================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => FMData.semAcento(s);
  const fmtN = (n) => Number(n).toLocaleString('pt-BR');
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const throttle = (fn, ms) => { let ult = 0, t; return (...a) => { const ag = performance.now(); clearTimeout(t); if (ag - ult >= ms) { ult = ag; fn(...a); } else t = setTimeout(() => { ult = performance.now(); fn(...a); }, ms - (ag - ult)); }; };
  const ico = (id) => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const mobile = () => matchMedia('(max-width:760px)').matches;
  const reduz = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  const coll = new Intl.Collator('pt-BR', { sensitivity: 'base' });

  function distKm(a, b) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const fmtDist = (km) => km < 1 ? `${Math.round(km * 1000 / 10) * 10} m` : `${km.toLocaleString('pt-BR', { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;

  function toast(msg, icone = 'i-check', ms = 3200) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = ico(icone) + `<span>${esc(msg)}</span>`;
    $('#toasts').append(t);
    setTimeout(() => { t.classList.add('sai'); setTimeout(() => t.remove(), 320); }, ms);
  }

  function contar(el, alvo) {
    const de = Number(el.dataset.v || 0);
    el.dataset.v = alvo;
    if (reduz() || de === alvo) { el.textContent = fmtN(alvo); return; }
    const t0 = performance.now(), dur = 520;
    const passo = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3;
      el.textContent = fmtN(Math.round(de + (alvo - de) * e));
      if (k < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }

  /* ================= estado ================= */
  const params = new URLSearchParams(location.search);
  const CAND = params.has('candidatas');
  const CORES_CMP = ['#F97316', '#2563EB', '#059669', '#DB2777'];
  const MAX_CMP = 4;
  const REDES = FMData.REDES;
  const ORDEM_REDE = ['propria', 'credenciada', 'pendente'];
  let catalogoComercial = [], avisoCotador = "";
  let cfg, D, ix, map, origem, manif, detalharUF = () => Promise.resolve();
  /* Cores de apresentação por categoria (não alteram a base). */
  const CORES_CATEGORIA = { hospital: '#0B2A55', pronto_atendimento: '#F97316', clinica: '#2563EB', laboratorio: '#0E7C86', diagnostico: '#7C3AED' };
  const S = {
    uf: '', cidade: '', operadoras: new Set(), produtos: new Set(), categorias: new Set(), redes: new Set(ORDEM_REDE),
    area: true, ordem: 'distancia', sel: null, modo: 'lista',
    cmp: [], cmpFiltro: 'todas', cmpBusca: '', filtroBusca: '', filtroContrato: '',
    ref: null, limite: 60, filtrados: [], visiveis: [], proximos: null
  };
  const corCat = (c) => ix.categoria.get(c)?.cor || '#081D36';
  const candidata = (e) => e?.status_localizacao === 'candidata_cnes';
  const localizavel = (e) => FMData.localizavel(e, { candidatas: CAND }) && !e._coordSuspeita;
  const podeRota = (e) => localizavel(e) && !candidata(e);
  const preliminar = (e) => e?.status_validacao === 'pendente_revisao';
  const disponivel = (e) => !!e && (e.visivel_catalogo !== false || (CAND && candidata(e)));
  const temCentro = (e) => Array.isArray(e?.centro) && e.centro.length === 2 && e.centro.every(Number.isFinite);
  const focarLocal = (e, opts = {}) => { if (map && temCentro(e)) map.flyTo({ center: e.centro, zoom: e.zoom || 12, offset: offsetMapa(), ...opts }); };
  const nomeCat = (c) => ix.categoria.get(c)?.nome || c;
  const corCmp = (pid) => CORES_CMP[S.cmp.indexOf(pid)] || '#94A3B8';
  const nomeOper = (id) => { const o = ix.operadora.get(id); return o ? (o.nome_fantasia || o.nome) : id; };
  const cobre = (pid, eid) => !!ix.estabPorProd.get(pid)?.has(eid);
  const glifo = (cat) => document.getElementById('c-' + cat) ? 'c-' + cat : 'c-clinica';

  /* Vínculo ANS de uma operadora: por registro ANS quando a operadora o informa;
     com uma única operadora na base, todo vínculo ANS do registro pertence a ela. */
  function vinculoANS(e, opId) {
    if (!e.ans) return false;
    const op = ix.operadora.get(opId);
    const regs = String(op?.registro_ans || '').split(/[|;,\s]+/).filter(Boolean);
    if (regs.length) return e.ans.split('|').some((r) => regs.includes(r));
    return D.operadoras.length === 1;
  }

  /* ================= carregamento ================= */
  async function iniciar() {
    const bar = $('#loaderBar'), msg = $('#loaderMsg');
    try {
      const r = await FMData.carregar({
        ignorarRascunho: params.has('oficial'),
        progresso: (p, m) => { bar.style.width = (p * 100) + '%'; msg.textContent = m; }
      });
      cfg = r.config; D = r.pacote; ix = r.indice; origem = r.origem; detalharUF = r.detalharUF; manif = r.manifesto;
    } catch (e) {
      console.error(e);
      msg.textContent = 'Não foi possível carregar os dados. Verifique se a plataforma está sendo servida por um servidor web.';
      return;
    }
    D.categorias = D.categorias.filter((c) => !c.interno).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    D.categorias.forEach((c) => { if (CORES_CATEGORIA[c.id]) c.cor = CORES_CATEGORIA[c.id]; });
    D.categorias.forEach((c) => S.categorias.add(c.id));
    const limCoord = FMData.limitesCoord(D.estabelecimentos, ix.cidade);
    for (const e of D.estabelecimentos) { const k = FMData.coordSuspeita(e, ix.cidade.get(e.cidade_id), limCoord.get(e.cidade_id)); if (k) e._coordSuspeita = k; }
    try { const cat = await FMData.getJSON("data/catalogo-comercial.json"); catalogoComercial = cat.registros || []; } catch (_) { /* catálogo opcional */ }
    lerURL();
    montarChips();
    montarLocal();
    montarBanner();
    montarMapa();
    ligarUI();
    renderTudo();
    // Deep links need the same on-demand record hydration as clicks in the list.
    if (S.sel && ix.estab.get(S.sel)?._parcial) {
      const id=S.sel, uf=ix.estab.get(id).uf;
      detalharUF(uf).then(()=>{ if(S.sel===id) renderDetalhe(ix.estab.get(id)); })
        .catch(()=>{ if(S.sel===id){ const el=$('#detCarregando'); if(el) el.innerHTML='<p class="muted">Não foi possível carregar a ficha completa. Tente novamente pela lista.</p>'; } });
    }
    bar.style.width = '100%';
    setTimeout(() => $('#loader').classList.add('fora'), 250);
  }

  /* ================= URL / compartilhamento ================= */
  function lerURL() {
    const g = (k) => params.get(k) || '';
    S.uf = g('uf').toUpperCase();
    S.cidade = g('cidade');
    if (S.cidade && ix.cidade.has(S.cidade) && !S.uf) S.uf = ix.cidade.get(S.cidade).uf;
    const cats = g('cat');
    if (cats) { S.categorias = new Set(cats.split(',').filter((c) => ix.categoria.has(c))); if (!S.categorias.size) D.categorias.forEach((c) => S.categorias.add(c.id)); }
    const redes = g('rede').split(',').filter((r) => REDES[r]);
    if (redes.length) S.redes = new Set(redes);
    g('op').split(',').filter((x) => ix.operadora.has(x)).forEach((x) => S.operadoras.add(x));
    g('prod').split(',').filter((x) => ix.produto.has(x)).forEach((x) => S.produtos.add(x));
    // Integração unidirecional: apenas registros ANS explícitos podem selecionar um plano.
    if (S.cidade && !ix.cidade.has(S.cidade)) {
      const achou = [...ix.cidade.values()].filter(c=> (!S.uf || c.uf===S.uf) && norm(c.nome)===norm(S.cidade));
      S.cidade=achou.length===1 ? achou[0].id : '';
    }
    if (S.cidade && !S.uf) S.uf = ix.cidade.get(S.cidade)?.uf || '';
    if (g('sku')) {
      const item=catalogoComercial.find(x=>x.sku===g('sku'));
      if (item && !S.cidade && item.cidade_id) { S.cidade=item.cidade_id; S.uf=item.uf; }
      if (item?.ativo && item.produto_id && ix.produto.has(item.produto_id)) { S.produtos.clear(); S.produtos.add(item.produto_id); }
      else { S.produtos.clear(); avisoCotador='Produto do Cotador sem identificação ANS ativa. A consulta abaixo é geral da cidade, não a rede deste produto.'; }
    } else if (g('ans') || g('registro_ans')) {
      const code=(g('ans')||g('registro_ans')).replace(/\D/g,'');
      const matches=D.produtos.filter(p=>p.ativo!==false && p.registro_ans===code);
      if (matches.length===1){ S.produtos.clear();S.produtos.add(matches[0].id); }
      else { S.produtos.clear(); avisoCotador='Registro ANS não localizado de forma única. A consulta abaixo não está filtrada por esse plano.'; }
    }
    S.cmp = g('cmp').split(',').filter((x) => ix.produto.has(x)).slice(0, MAX_CMP);
    if (g('modo') === 'comparar') S.modo = 'comparar';
    if (g('u') && disponivel(ix.estab.get(g('u')))) S.sel = g('u');
  }

  function linkAtual({ comVista = true } = {}) {
    const u = new URL(location.href.split('?')[0].split('#')[0]);
    const p = u.searchParams;
    if (CAND) p.set('candidatas', '1');
    if (avisoCotador) for (const k of ['sku','ans','registro_ans']) if (params.get(k)) p.set(k,params.get(k));
    if (S.uf) p.set('uf', S.uf);
    if (S.cidade) p.set('cidade', S.cidade);
    if (S.categorias.size && S.categorias.size < D.categorias.length) p.set('cat', [...S.categorias].join(','));
    if (S.redes.size < ORDEM_REDE.length) p.set('rede', [...S.redes].join(','));
    if (S.operadoras.size) p.set('op', [...S.operadoras].join(','));
    if (S.produtos.size) p.set('prod', [...S.produtos].join(','));
    if (S.modo === 'comparar') p.set('modo', 'comparar');
    if (S.cmp.length) p.set('cmp', S.cmp.join(','));
    if (S.sel) p.set('u', S.sel);
    if (comVista && map) {
      const c = map.getCenter();
      p.set('c', `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`);
      p.set('z', map.getZoom().toFixed(2));
    }
    return u.toString();
  }
  const salvarURL = debounce(() => { try { history.replaceState(null, '', linkAtual()); } catch (_) { /* sandbox */ } }, 350);

  /* ================= filtragem ================= */
  function produtosAlvo() {
    if (S.produtos.size) return [...S.produtos];
    if (S.operadoras.size) return [...S.operadoras].flatMap((o) => (ix.prodPorOper.get(o) || []).map((p) => p.id));
    return null;
  }
  // Região comercial integrada: município legal e endereço das unidades permanecem intactos.
  const REGIAO_GO = new Set(['5208707', '5201405']);
  const integradaGO = id => REGIAO_GO.has(id);
  const cidadeAbrangida = (id, selecao = S.cidade) => !selecao || id === selecao || (integradaGO(selecao) && integradaGO(id));
  const rotuloCidade = c => integradaGO(c?.id) ? 'Goiânia + Aparecida de Goiânia' : (c?.nome || '');
  const fotoLocal = e => typeof e?.foto === 'string' && /^assets\/img\/hospitais\/es_[a-z0-9_]+\.jpg$/.test(e.foto) ? e.foto : '';
  function baseLocal(ignorarCategoria) {
    const todasRedes = S.redes.size === ORDEM_REDE.length;
    return D.estabelecimentos.filter((e) => disponivel(e)
      && (ignorarCategoria || S.categorias.has(e.categoria))
      && (todasRedes || S.redes.has(e.rede))
      && (!S.uf || e.uf === S.uf) && cidadeAbrangida(e.cidade_id));
  }
  function aplicaProdutos(lista) {
    if (S.modo === 'comparar' && S.cmp.length) {
      lista = lista.filter((e) => S.cmp.some((p) => cobre(p, e.id)));
      if (S.cmpFiltro === 'comum') lista = lista.filter((e) => S.cmp.every((p) => cobre(p, e.id)));
      else if (S.cmpFiltro !== 'todas') lista = lista.filter((e) => cobre(S.cmpFiltro, e.id) && S.cmp.every((p) => p === S.cmpFiltro || !cobre(p, e.id)));
      return lista;
    }
    const alvo = conjuntoAlvo();
    if (!alvo) return lista;
    const ops = !S.produtos.size ? [...S.operadoras] : [];
    return lista.filter((e) => alvo.has(e.id) || ops.some((o) => vinculoANS(e, o)));
  }
  /* Conjunto de unidades vinculadas aos planos-alvo (calculado uma vez por seleção).
     Com milhares de produtos por operadora, testar plano a plano em cada unidade era lento. */
  const cacheAlvo = { chave: '', set: null };
  function conjuntoAlvo() {
    const alvo = produtosAlvo();
    if (!alvo) return null;
    const chave = S.produtos.size ? 'p:' + [...S.produtos].sort().join(',') : 'o:' + [...S.operadoras].sort().join(',');
    if (cacheAlvo.chave === chave) return cacheAlvo.set;
    const set = new Set();
    for (const p of alvo) { const ids = ix.estabPorProd.get(p); if (ids) for (const id of ids) set.add(id); }
    cacheAlvo.chave = chave; cacheAlvo.set = set;
    return set;
  }
  const filtrar = () => S.proximos ? listaProximos() : aplicaProdutos(baseLocal(false));

  /* ================= atendimento mais próximo ================= */
  function refCidade(c) {
    if (!c) return null;
    if (temCentro(c)) return { lng: c.centro[0], lat: c.centro[1] };
    const pts = D.estabelecimentos.filter((e) => e.cidade_id === c.id && localizavel(e));
    if (!pts.length) return null;
    return { lat: pts.reduce((a, e) => a + e.lat, 0) / pts.length, lng: pts.reduce((a, e) => a + e.lng, 0) / pts.length };
  }
  function listaProximos() {
    const P = S.proximos;
    const cats = P.cat ? new Set([P.cat]) : S.categorias;
    const todasRedes = S.redes.size === ORDEM_REDE.length;
    const base = D.estabelecimentos.filter((e) => disponivel(e) && localizavel(e) && cats.has(e.categoria) && (todasRedes || S.redes.has(e.rede)) && !cidadeAbrangida(e.cidade_id, P.cidade));
    return aplicaProdutos(base).map((e) => ({ e, d: distKm(P.ref, e) })).sort((a, b) => a.d - b.d).slice(0, 20).map((x) => x.e);
  }
  function verProximos(cat) {
    const c = ix.cidade.get(S.cidade);
    const ref = refCidade(c);
    if (!ref) return toast('Esta cidade não tem ponto de referência no mapa para calcular distâncias.', 'i-info', 4500);
    S.proximos = { cat, ref, cidade: c.id, nome: c.nome };
    S.area = false; S.ordem = 'distancia'; S.sel = null;
    trocarView('lista');
    definirRef(ref.lng, ref.lat, 'cidade', c.nome);
    mudou();
    const l = S.filtrados.slice(0, 5);
    if (map && l.length) {
      const b = new maplibregl.LngLatBounds([ref.lng, ref.lat], [ref.lng, ref.lat]);
      l.forEach((e) => b.extend([e.lng, e.lat]));
      map.fitBounds(b, { padding: paddingMapa(), maxZoom: 13, duration: 900 });
    }
  }
  function sairProximos() {
    S.proximos = null; S.ref = null; mkRef?.remove(); mkRef = null;
    mudou();
    enquadrarCidade();
  }

  /* ================= estado e cidade ================= */
  function montarLocal() {
    $('#selUF').addEventListener('change', (ev) => selecionarUF(ev.target.value));
    $('#selCidade').addEventListener('change', (ev) => selecionarCidade(ev.target.value));
    renderLocal();
  }
  function renderLocal() {
    const estados = (D.localidades.estados || []).slice().sort((a, b) => coll.compare(a.nome, b.nome));
    const cidades = (D.localidades.cidades || []).filter((c) => !S.uf || c.uf === S.uf).sort((a, b) => coll.compare(a.nome, b.nome) || a.uf.localeCompare(b.uf));
    const su = $('#selUF'), sc = $('#selCidade');
    su.innerHTML = '<option value="">Todo o Brasil</option>' + estados.map((e) => `<option value="${esc(e.uf)}">${esc(e.nome)}</option>`).join('');
    sc.innerHTML = `<option value="">${S.uf ? 'Todas as cidades' : 'Escolha a cidade'}</option>` + cidades.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}${S.uf ? '' : ' – ' + esc(c.uf)}</option>`).join('');
    su.value = S.uf; sc.value = S.cidade;
    su.closest('.lsel').classList.toggle('ativo', !!S.uf);
    sc.closest('.lsel').classList.toggle('ativo', !!S.cidade);
  }
  function selecionarUF(uf) {
    S.uf = uf; S.cidade = ''; S.proximos = null; S.ref = null; mkRef?.remove(); mkRef = null;
    S.sel = null; trocarView(S.modo); S.area = !uf;
    renderLocal(); mudou();
    const e = ix.estado.get(uf);
    if (!uf) map?.flyTo({ center: cfg.mapa.centro_inicial, zoom: cfg.mapa.zoom_inicial, offset: offsetMapa() });
    else if (temCentro(e) && !S.filtrados.some(localizavel)) focarLocal(e);
    else enquadrar();
  }
  function selecionarCidade(id) {
    if (!id) return selecionarUF(S.uf);
    const c = ix.cidade.get(id);
    if (!c) return;
    S.cidade = c.id; S.uf = c.uf; S.proximos = null; S.ref = null; mkRef?.remove(); mkRef = null;
    S.sel = null; trocarView(S.modo); S.area = false;
    if (mobile() && sheet.estado === 'min') definirSheet('mid');
    renderLocal(); mudou();
    enquadrarCidade();
  }
  function enquadrarCidade() {
    const c = ix.cidade.get(S.cidade);
    if (!c || !map) return;
    const pts = D.estabelecimentos.filter((e) => cidadeAbrangida(e.cidade_id, c.id) && disponivel(e) && localizavel(e));
    if (pts.length > 1) {
      const b = new maplibregl.LngLatBounds();
      pts.forEach((e) => b.extend([e.lng, e.lat]));
      map.fitBounds(b, { padding: paddingMapa(), maxZoom: 14, duration: 900 });
    } else if (pts.length === 1) map.flyTo({ center: [pts[0].lng, pts[0].lat], zoom: 14, offset: offsetMapa() });
    else focarLocal(c);
  }

  /* ================= ícones dos pontos (canvas → GPU) ================= */
  const PIN_PATH = 'M18 42.5S3.5 29.6 3.5 18.5a14.5 14.5 0 0 1 29 0C32.5 29.6 18 42.5 18 42.5z';
  const GLIFOS = {
    hospital: (c) => { c.fill(new Path2D('M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z')); },
    pronto_atendimento: (c) => { c.fill(new Path2D('M13.5 2 5 13.5h6L9.5 22 19 10h-6z')); },
    clinica: (c) => { c.lineWidth = 2.4; c.lineCap = 'round'; c.stroke(new Path2D('M6 3v6a4 4 0 0 0 8 0V3')); c.stroke(new Path2D('M10 13v2.5a4.5 4.5 0 0 0 9 0V13')); c.beginPath(); c.arc(19, 11, 2.4, 0, 7); c.fill(); },
    laboratorio: (c) => { c.lineWidth = 2.3; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke(new Path2D('M9 3h6M10 3v6.5L4.8 18.6A1.6 1.6 0 0 0 6.2 21h11.6a1.6 1.6 0 0 0 1.4-2.4L14 9.5V3')); c.fill(new Path2D('M7.3 15h9.4l2 3.6H5.3z')); },
    diagnostico: (c) => { c.lineWidth = 2.3; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke(new Path2D('M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 15.5z')); c.stroke(new Path2D('M6.5 11h3l1.5-3 2 6 1.5-3h3')); c.stroke(new Path2D('M9 21h6')); }
  };
  function desenharIcone(id) {
    const [, cat, rede, mask = ''] = id.split(':');
    const R = 2, top = mask ? 14 : 0, W = 36, H = 44 + top;
    const cv = document.createElement('canvas');
    cv.width = W * R; cv.height = H * R;
    const c = cv.getContext('2d');
    c.scale(R, R);
    const cor = ix.categoria.get(cat)?.cor || '#081D36';
    if (mask) {
      const n = mask.length, gap = 10, x0 = W / 2 - (n - 1) * gap / 2;
      c.fillStyle = '#fff'; c.beginPath(); c.roundRect?.(x0 - 7, 1, (n - 1) * gap + 14, 11, 5.5); c.fill();
      [...mask].forEach((b, i) => {
        c.beginPath(); c.arc(x0 + i * gap, 6.5, 3.4, 0, 7);
        c.fillStyle = b === '1' ? CORES_CMP[i] : '#fff'; c.fill();
        c.lineWidth = 1.5; c.strokeStyle = CORES_CMP[i]; c.stroke();
      });
    }
    c.translate(0, top);
    c.save();
    c.shadowColor = 'rgba(8,29,54,.35)'; c.shadowBlur = 4; c.shadowOffsetY = 2;
    const pin = new Path2D(PIN_PATH);
    c.fillStyle = rede === 'pendente' ? '#fff' : cor; c.fill(pin);
    c.restore();
    c.lineWidth = 2.5;
    if (rede === 'pendente') { c.setLineDash([3.2, 2.4]); c.strokeStyle = cor; } else c.strokeStyle = '#fff';
    c.stroke(pin); c.setLineDash([]);
    c.save();
    c.translate(10, 10.5); c.scale(16 / 24, 16 / 24);
    c.fillStyle = c.strokeStyle = rede === 'pendente' ? cor : '#fff';
    (GLIFOS[cat] || GLIFOS.clinica)(c);
    c.restore();
    if (rede === 'propria') {
      c.beginPath(); c.arc(29.5, 6.5, 6, 0, 7);
      c.fillStyle = REDES.propria.cor; c.fill(); c.lineWidth = 2; c.strokeStyle = '#fff'; c.stroke();
      c.fillStyle = '#fff'; c.fill(new Path2D('M29.5 2.9l1.05 2.15 2.35.34-1.7 1.66.4 2.34-2.1-1.1-2.1 1.1.4-2.34-1.7-1.66 2.35-.34z'));
    }
    return { width: cv.width, height: cv.height, data: c.getImageData(0, 0, cv.width, cv.height).data };
  }
  const cacheURL = new Map();
  const iconeURL = (cat, rede) => { const k = cat + rede; if (cacheURL.has(k)) return cacheURL.get(k); const im = desenharIcone(`p:${cat}:${rede}`); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0); const u = cv.toDataURL(); cacheURL.set(k, u); return u; };

  /* ================= mapa ================= */
  const clusters = new Map();   // agrupamentos HTML visíveis
  let cacheCl = new Map();
  let mkSel = null, mkHl = null, tip = null;

  function paddingMapa() {
    if (mobile()) return { top: 130, bottom: alturaSheet() + 20, left: 30, right: 30 };
    return { top: 140, bottom: 40, left: 14 + 408 + 40, right: 90 };
  }

  /* Deslocamento do centro para compensar painel e gaveta. Não usamos `padding` na câmera:
     no MapLibre ele fica gravado no mapa e, com valores grandes, impede o carregamento
     das camadas no topo da tela. */
  function offsetMapa() {
    const p = paddingMapa();
    return [Math.round((p.left - p.right) / 2), Math.round((p.top - p.bottom) / 2)];
  }

  function montarMapa() {
    let center = cfg.mapa.centro_inicial, zoom = cfg.mapa.zoom_inicial;
    const c = (params.get('c') || '').split(',').map(Number), z = Number(params.get('z'));
    if (c.length === 2 && c.every(Number.isFinite) && Number.isFinite(z) && z > 0) { center = [c[1], c[0]]; zoom = z; }
    else if (S.sel && localizavel(ix.estab.get(S.sel))) { const e = ix.estab.get(S.sel); center = [e.lng, e.lat]; zoom = (cfg.mapa.cluster_zoom_max || 15) + 1.2; }
    else if (S.cidade && temCentro(ix.cidade.get(S.cidade))) { const cc = ix.cidade.get(S.cidade); center = cc.centro; zoom = cc.zoom || 12; }
    else if (S.uf && temCentro(ix.estado.get(S.uf))) { const ee = ix.estado.get(S.uf); center = ee.centro; zoom = ee.zoom || 7; }

    map = new maplibregl.Map({
      container: 'map', style: cfg.mapa.estilo, center, zoom,
      minZoom: 3.2, maxZoom: 19, maxBounds: [[-82, -40], [-22, 12]],
      attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 150
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: cfg.mapa.atribuicao }), 'bottom-right');

    let estiloFalhou = false;
    map.on('error', (ev) => {
      if (!estiloFalhou && !map.isStyleLoaded() && String(ev?.error?.message || '').match(/style|fetch|Failed/i)) {
        estiloFalhou = true;
        if (cfg.mapa.estilo_alternativo) map.setStyle(cfg.mapa.estilo_alternativo);
        else toast('Não foi possível carregar o mapa base. Verifique a conexão.', 'i-info', 6000);
      }
    });
    map.on('styleimagemissing', (ev) => {
      if (!ev.id.startsWith('p:') || map.hasImage(ev.id)) return;
      map.addImage(ev.id, desenharIcone(ev.id), { pixelRatio: 2 });
    });

    map.on('load', () => {
      if (mobile()) document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      map.addSource('u', {
        type: 'geojson', data: geo([]), cluster: true,
        clusterRadius: cfg.mapa.cluster_raio || 54, clusterMaxZoom: cfg.mapa.cluster_zoom_max || 15,
        clusterProperties: Object.fromEntries(D.categorias.map((c) => [c.id, ['+', ['case', ['==', ['get', 'c'], c.id], 1, 0]]]))
      });
      map.addLayer({
        id: 'pts', type: 'symbol', source: 'u', filter: ['!', ['has', 'point_count']],
        layout: {
          'icon-image': ['get', 'ic'], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.72, 13, 0.92, 16, 1], 'symbol-sort-key': ['get', 'o'],
          'symbol-z-order': 'source'
        }
      });
      atualizarFonte();
      map.once('idle', () => renderPainel());
      addEventListener('orientationchange', () => setTimeout(() => { map.resize(); map.triggerRepaint(); }, 300));
      const atualizar = () => desenharClusters();
      map.on('moveend', () => { atualizar(); renderLista(); if (S.modo === 'comparar') renderComparar(); salvarURL(); });
      map.on('zoom', throttle(atualizar, 180));
      map.on('sourcedata', (ev) => { if (ev.sourceId === 'u' && ev.isSourceLoaded) atualizar(); });
      map.on('idle', atualizar);
      ligarCamadaPontos();
      if (S.sel) abrirDetalhe(S.sel, { voar: false });
    });
  }

  function ligarCamadaPontos() {
    tip = document.createElement('div');
    tip.className = 'map-tip';
    tip.hidden = true;
    $('#app').append(tip);
    let atual = null;
    map.on('mousemove', 'pts', (ev) => {
      const f = ev.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = 'pointer';
      const id = f.properties.id;
      if (atual !== id) { if (atual) realcarItem(atual, false); atual = id; realcarItem(id, true); }
      const e = ix.estab.get(id);
      tip.innerHTML = `<b>${esc(e.nome)}</b><span>${esc(nomeCat(e.categoria))} · ${esc(REDES[e.rede]?.curto || '')}</span>`;
      tip.hidden = false;
      tip.style.transform = `translate(${ev.point.x}px, ${ev.point.y - 46}px)`;
    });
    map.on('mouseleave', 'pts', () => { map.getCanvas().style.cursor = ''; tip.hidden = true; if (atual) realcarItem(atual, false); atual = null; });
    map.on('click', 'pts', (ev) => { const f = ev.features?.[0]; if (f) { tip.hidden = true; abrirDetalhe(f.properties.id, { voar: false }); } });
  }

  function iconeDe(e) {
    let mask = '';
    if (S.modo === 'comparar' && S.cmp.length > 1) mask = S.cmp.map((p) => cobre(p, e.id) ? '1' : '0').join('');
    return `p:${e.categoria}:${e.rede}${mask ? ':' + mask : ''}`;
  }
  function geo(lista) {
    const ordem = { pendente: 0, credenciada: 1, propria: 2 };
    return {
      type: 'FeatureCollection',
      features: lista.filter(localizavel).map((e) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [e.lng, e.lat] }, properties: { id: e.id, c: e.categoria, ic: iconeDe(e), o: ordem[e.rede] ?? 1 } }))
    };
  }

  function atualizarFonte() {
    S.filtrados = filtrar();
    S.limite = 60;
    const src = map && map.getSource && map.getSource('u');
    if (src) {
      src.setData(geo(S.filtrados));
      for (const [, m] of clusters) m.remove();
      clusters.clear();
      cacheCl = new Map();
    }
    marcarSelecionado();
  }

  function desenharClusters() {
    if (!map.getSource('u') || !map.isSourceLoaded('u')) return;
    const vistos = new Map();
    for (const f of map.querySourceFeatures('u', { filter: ['has', 'point_count'] })) {
      const p = f.properties;
      const [lo, la] = f.geometry.coordinates;
      const chave = `${p.cluster_id}:${lo.toFixed(4)}:${la.toFixed(4)}:${p.point_count}`;
      if (vistos.has(chave)) continue;
      let m = cacheCl.get(chave);
      if (!m) { m = criarCluster(p, f.geometry.coordinates); cacheCl.set(chave, m); }
      vistos.set(chave, m);
      if (!clusters.has(chave)) m.addTo(map);
    }
    for (const [k, m] of clusters) if (!vistos.has(k)) m.remove();
    clusters.clear();
    vistos.forEach((m, k) => clusters.set(k, m));
    if (cacheCl.size > 4000) cacheCl = new Map(vistos);
  }

  function criarPin(id, classe) {
    const e = ix.estab.get(id);
    if (!e || !localizavel(e)) return null;
    const el = document.createElement('div');
    el.className = 'mk ' + classe;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="pin"><img src="${iconeURL(e.categoria, e.rede)}" width="36" height="44" alt=""></div>`;
    el.addEventListener('click', (ev) => { ev.stopPropagation(); abrirDetalhe(id, { voar: false }); });
    return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([e.lng, e.lat]);
  }

  function criarCluster(p, coords) {
    const n = p.point_count;
    const tam = Math.round(38 + Math.min(24, Math.log2(n) * 3.4));
    let acc = 0;
    const partes = D.categorias.map((c) => {
      const v = p[c.id] || 0; if (!v) return '';
      const a = acc / n * 100; acc += v; const b = acc / n * 100;
      return `${c.cor} ${a}% ${b}%`;
    }).filter(Boolean);
    const el = document.createElement('div');
    el.className = 'cl';
    el.style.cssText = `width:${tam}px;height:${tam}px;--g:conic-gradient(${partes.join(',') || '#081D36 0 100%'})`;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `${n} unidades agrupadas. Aproximar.`);
    el.tabIndex = 0;
    el.innerHTML = `<span class="cl-i"><span class="ring"></span><span class="core">${n >= 1000 ? (n / 1000).toFixed(1).replace('.', ',') + ' mil' : n}</span></span>`;
    const abrir = (ev) => {
      ev.stopPropagation();
      Promise.resolve(map.getSource('u').getClusterExpansionZoom(p.cluster_id))
        .then((z) => map.easeTo({ center: coords, zoom: Math.min(z + 0.4, 18), duration: 650 }))
        .catch(() => map.easeTo({ center: coords, zoom: map.getZoom() + 2 }));
    };
    el.addEventListener('click', abrir);
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrir(ev); });
    return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(coords);
  }

  function realcarPin(id, on) {
    if (mkHl) { mkHl.remove(); mkHl = null; }
    if (!on || !map || id === S.sel) return;
    mkHl = criarPin(id, 'hl');
    if (mkHl) mkHl.addTo(map);
  }
  function realcarItem(id, on) {
    const li = $(`.item[data-id="${CSS.escape(id)}"]`);
    if (li) li.classList.toggle('hl', on);
  }
  function marcarSelecionado() {
    if (mkSel) { mkSel.remove(); mkSel = null; }
    if (!map || !S.sel) return;
    mkSel = criarPin(S.sel, 'mk-sel');
    if (mkSel) { mkSel.getElement().style.zIndex = 5; mkSel.addTo(map); }
  }

  /* marcadores de referência (você / endereço) */
  let mkRef = null;
  function definirRef(lng, lat, tipo, rotulo) {
    S.ref = { lng, lat, tipo, rotulo };
    if (mkRef) mkRef.remove();
    const el = document.createElement('div');
    if (tipo === 'voce') { el.className = 'eu'; mkRef = new maplibregl.Marker({ element: el, anchor: 'center' }); }
    else { el.className = 'ref'; el.innerHTML = ico('i-pin'); mkRef = new maplibregl.Marker({ element: el, anchor: 'bottom' }); }
    el.title = rotulo || '';
    mkRef.setLngLat([lng, lat]).addTo(map);
    S.ordem = 'distancia';
  }

  /* ================= chips ================= */
  function montarChips() {
    const nav = $('#chips');
    nav.innerHTML = `<button class="chip filtros" type="button" id="chipFiltros">${ico('i-filter')}Filtros<span class="badge" hidden></span></button>`
      + D.categorias.map((c) => `<button class="chip" type="button" data-cat="${esc(c.id)}" style="--c:${esc(c.cor)}" aria-pressed="true"><span class="dot">${ico(glifo(c.id))}</span>${esc(c.plural)}<span class="n"></span></button>`).join('');
    nav.addEventListener('click', (ev) => {
      const b = ev.target.closest('.chip');
      if (!b) return;
      if (b.id === 'chipFiltros') return abrirFiltros();
      const c = b.dataset.cat;
      if (S.categorias.size === D.categorias.length) S.categorias = new Set([c]);
      else if (S.categorias.has(c)) { S.categorias.delete(c); if (!S.categorias.size) D.categorias.forEach((x) => S.categorias.add(x.id)); }
      else S.categorias.add(c);
      mudou();
    });
  }
  function renderChips() {
    const base = aplicaProdutos(baseLocal(true));
    const por = {};
    base.forEach((e) => { por[e.categoria] = (por[e.categoria] || 0) + 1; });
    $$('#chips .chip[data-cat]').forEach((b) => {
      b.setAttribute('aria-pressed', S.categorias.has(b.dataset.cat));
      b.querySelector('.n').textContent = D.estabelecimentos.length ? fmtN(por[b.dataset.cat] || 0) : '';
    });
    const n = S.operadoras.size + S.produtos.size + (S.redes.size < ORDEM_REDE.length ? 1 : 0) + (S.categorias.size < D.categorias.length ? 1 : 0);
    const bd = $('#chipFiltros .badge');
    bd.hidden = !n; bd.textContent = n;
  }

  /* ================= banner ================= */
  function montarBanner() {
    const b = $('#banner');
    if (avisoCotador) {
      b.hidden=false; b.className='banner rasc aviso-cotador';
      b.innerHTML=ico('i-info')+'<span>'+esc(avisoCotador)+'</span><button type="button" id="confirmarCotador">Entendi</button>';
      $('#confirmarCotador').onclick=()=>{ avisoCotador=''; montarBanner(); salvarURL(); };
    } else if (origem === 'teste') {
      b.hidden = false; b.className = 'banner';
      b.innerHTML = `${ico('i-info')}<span>Modo de teste · dados fictícios</span><button type="button" id="sairDemo">Sair</button>`;
      $('#sairDemo').onclick = () => { location.href = location.pathname; };
    } else if (origem === 'rascunho') {
      b.hidden = false; b.className = 'banner rasc';
      b.innerHTML = `${ico('i-info')}<span>Rascunho do painel ativo neste navegador</span><button type="button" id="verOficial">Ver base publicada</button>`;
      $('#verOficial').onclick = () => { location.href = location.pathname + '?oficial=1'; };
    } else if (D.estabelecimentos.some(preliminar)) {
      b.hidden = false; b.className = 'banner rasc';
      b.innerHTML = CAND ? `${ico('i-info')}<span>Filiais candidatas · sem cobertura confirmada</span><button type="button" id="modoCand">Sair</button>` : `${ico('i-info')}<span>Base documental · validar contrato</span><button type="button" id="modoCand">Conferir filiais</button>`;
      $('#modoCand').onclick = () => { const u = new URL(location.href); if (u.searchParams.has('candidatas')) u.searchParams.delete('candidatas'); else u.searchParams.set('candidatas', '1'); u.searchParams.delete('u'); location.href = u.toString(); };
    }
  }

  /* ================= painel: lista ================= */
  function refPonto() {
    if (S.ref) return S.ref;
    if (map) { const c = map.getCenter(); return { lat: c.lat, lng: c.lng, tipo: 'centro' }; }
    return null;
  }
  const distUtil = () => !!S.ref || (map && map.getZoom() >= 9);

  function visiveis() {
    let l = S.filtrados;
    if (S.area && map && map.loaded()) {
      const b = map.getBounds();
      const w = b.getWest(), e = b.getEast(), s = b.getSouth(), n = b.getNorth();
      l = l.filter((x) => localizavel(x) && x.lng >= w && x.lng <= e && x.lat >= s && x.lat <= n);
    }
    const r = refPonto();
    const comD = l.map((e) => ({ e, d: r && localizavel(e) ? distKm(r, e) : null }));
    if (S.ordem === 'nome') comD.sort((a, b) => coll.compare(a.e.nome, b.e.nome));
    else if (S.ordem === 'cobertura') comD.sort((a, b) => (ix.prodPorEstab.get(b.e.id)?.size || 0) - (ix.prodPorEstab.get(a.e.id)?.size || 0) || coll.compare(a.e.nome, b.e.nome));
    else comD.sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity) || coll.compare(a.e.nome, b.e.nome));
    return comD;
  }

  function contexto() {
    const partes = [];
    if (S.cidade && ix.cidade.has(S.cidade)) partes.push(rotuloCidade(ix.cidade.get(S.cidade)));
    else if (S.uf && ix.estado.has(S.uf)) partes.push(ix.estado.get(S.uf).nome);
    if (S.area) partes.push('área visível do mapa');
    if (S.ref?.tipo === 'voce') partes.push('perto de você');
    else if (S.ref?.tipo === 'busca') partes.push(`perto de ${S.ref.rotulo}`);
    return partes.join(' · ');
  }

  function pillsFiltro() {
    const p = [];
    if (S.redes.size < ORDEM_REDE.length) S.redes.forEach((r) => p.push(['rede', r, REDES[r].nome]));
    S.operadoras.forEach((o) => p.push(['op', o, nomeOper(o)]));
    S.produtos.forEach((x) => p.push(['prod', x, ix.produto.get(x)?.nome || x]));
    if (S.ref) p.push(['ref', '', S.ref.tipo === 'voce' ? 'Minha localização' : S.ref.rotulo]);
    if (!p.length) return '';
    return `<div class="pills">${p.map(([t, v, n]) => `<span class="pill">${esc(n)}<button type="button" data-rm="${t}" data-v="${esc(v)}" aria-label="Remover filtro ${esc(n)}">${ico('i-x')}</button></span>`).join('')}</div>`;
  }

  const seloRede = (e) => `<span class="rede rede-${esc(e.rede)}">${esc(REDES[e.rede]?.curto || '')}</span>`;

  function itemHTML({ e, d }, i, comDots) {
    const n = ix.prodPorEstab.get(e.id)?.size || 0;
    const alvo = S.modo !== 'comparar' && produtosAlvo();
    let cobAlvo = 0;
    if (alvo) { if (S.produtos.size) cobAlvo = alvo.filter((p) => cobre(p, e.id)).length; else { const m = ix.prodPorEstab.get(e.id); if (m) for (const pid of m.keys()) if (S.operadoras.has(ix.produto.get(pid)?.operadora_id)) cobAlvo++; } }
    let cob;
    if (candidata(e)) cob = 'Filial candidata · sem cobertura confirmada';
    else if (alvo && cobAlvo) cob = `<span class="ok">${ico('i-check')}Listado em ${cobAlvo} ${cobAlvo > 1 ? 'dos planos filtrados' : 'plano filtrado'}</span>`;
    else if (n) cob = `${fmtN(n)} plano${n > 1 ? 's' : ''} documentado${n > 1 ? 's' : ''} · a conferir`;
    else if (e.rede === 'propria') cob = 'Unidade própria · plano a confirmar';
    else if (e.ans) cob = 'Vínculo ANS · plano a confirmar';
    else cob = 'Rede a confirmar';
    const semLocal = !localizavel(e);
    const dist = d != null && distUtil()
      ? `<span class="dist">${fmtDist(d)}<small>${S.ref?.tipo === 'voce' ? 'de você' : S.ref?.tipo === 'cidade' ? 'da cidade' : S.ref ? 'do endereço' : 'do centro'}</small></span>` : '<span></span>';
    const dots = comDots ? `<div class="dots">${S.cmp.map((p) => `<i style="--pc:${corCmp(p)}" class="${cobre(p, e.id) ? 'on' : ''}" title="${esc(ix.produto.get(p)?.nome)}"></i>`).join('')}</div>` : `<div class="cob">${seloRede(e)}<span>${cob}</span></div>`;
    return `<li><button class="item${e.rede === 'pendente' ? ' pend' : ''}" type="button" data-id="${esc(e.id)}" style="--i:${Math.min(i, 14)};--c:${corCat(e.categoria)}">
      <span class="gl ${fotoLocal(e) ? 'foto-thumb' : ''}">${ico(glifo(e.categoria))}${fotoLocal(e) ? `<img loading="lazy" src="${esc(fotoLocal(e))}" alt="">` : ''}</span>
      <span><h4>${esc(e.nome)}${e.atendimento_24h ? '<span class="tag24">24h</span>' : ''}</h4>
      <div class="meta">${esc(nomeCat(e.categoria))}${e.bairro ? ' · ' + esc(e.bairro) : ''}${e.cidade ? ' · ' + esc(e.cidade) : ''}${e.uf ? ' · ' + esc(e.uf) : ''}${semLocal ? ' · sem localização no mapa' : ''}</div>${dots}</span>${dist}</button></li>`;
  }

  const ARTE_VAZIA = `<svg class="art" viewBox="0 0 300 170" aria-hidden="true"><rect x="10" y="20" width="280" height="140" rx="22" fill="#F1F5F9"/><path d="M10 110c60-30 90 20 150-10s90-40 130-20" stroke="#DCE4EE" stroke-width="14" fill="none"/><path d="M60 20v140M180 20v140M10 70h280" stroke="#E3E9F1" stroke-width="5"/><g transform="translate(130 38)"><path d="M20 62S2 46 2 30a18 18 0 0 1 36 0c0 16-18 32-18 32z" fill="#F97316"/><path d="M17 20h6v7h7v6h-7v7h-6v-7h-7v-6h7z" fill="#fff"/></g><g transform="translate(70 70) scale(.7)" opacity=".9"><path d="M20 62S2 46 2 30a18 18 0 0 1 36 0c0 16-18 32-18 32z" fill="#081D36"/></g><g transform="translate(210 82) scale(.6)" opacity=".8"><path d="M20 62S2 46 2 30a18 18 0 0 1 36 0c0 16-18 32-18 32z" fill="#2563EB"/></g></svg>`;

  function cabecalhoCidade() {
    if (!S.cidade || !ix.cidade.has(S.cidade)) {
      return `<div class="alerta" style="background:var(--card2);border-color:var(--line)"><b>${S.uf ? 'Escolha a cidade' : 'Escolha o estado e a cidade'}</b><p style="margin-bottom:0">Use os seletores em destaque no topo para centralizar o mapa, ver a rede de atendimento da cidade e baixar o PDF.</p></div>`;
    }
    const c = ix.cidade.get(S.cidade);
    const por = {};
    S.filtrados.forEach((e) => { por[e.categoria] = (por[e.categoria] || 0) + 1; });
    const hosp = aplicaProdutos(baseLocal(true)).filter((e) => e.categoria === 'hospital').length;
    const temRef = !!refCidade(c);
    let alerta = '';
    if (!hosp) alerta = `<div class="alerta"><b>Nenhum hospital localizado nesta cidade</b><p>Não há hospital cadastrado em ${esc(rotuloCidade(c))} com os filtros atuais. Isso não confirma ausência de cobertura.</p>${temRef ? `<button class="btn primary sm" type="button" data-acao="proximos" data-cat="hospital">${ico('i-locate')}Ver a opção mais próxima</button>` : '<p style="margin:0">A cidade não tem ponto de referência no mapa para calcular distâncias.</p>'}</div>`;
    else if (!S.filtrados.length && temRef) alerta = `<div class="alerta"><b>Nenhuma unidade com esses filtros nesta cidade</b><p>Veja as opções mais próximas de ${esc(rotuloCidade(c))} que atendem aos filtros.</p><button class="btn primary sm" type="button" data-acao="proximos" data-cat="">${ico('i-locate')}Ver a opção mais próxima</button></div>`;
    return `${alerta}<div class="cidade-card"><h3>${esc(rotuloCidade(c))} <small>${esc(ix.estado.get(c.uf)?.nome || c.uf)} · ${fmtN(S.filtrados.length)} unidade${S.filtrados.length === 1 ? '' : 's'}</small></h3>
      <div class="cats">${D.categorias.filter((k) => por[k.id]).map((k) => `<span style="--c:${esc(k.cor)}"><i></i>${esc(k.plural)} ${fmtN(por[k.id])}</span>`).join('') || '<span>Nenhuma unidade com os filtros atuais</span>'}</div>
      <button class="btn primary" type="button" data-acao="pdf-cidade" ${S.filtrados.length ? '' : 'disabled'}>${ico('i-pdf')} Baixar rede de atendimento em PDF</button>
      <p class="dica">${integradaGO(c.id) ? 'Consulta regional integrada: Goiânia e Aparecida mantêm seus endereços e municípios reais. O PDF inclui as duas cidades.' : 'O PDF inclui as unidades da cidade que atendem aos filtros aplicados, organizadas por categoria.'}</p></div>`;
  }

  function renderLista() {
    if (S.modo !== 'lista') return;
    const v = $('#viewLista');
    if (!D.estabelecimentos.length) {
      v.innerHTML = `<div class="vazio">${ARTE_VAZIA}<h3>A rede credenciada está a caminho</h3>
        <p>A base de estabelecimentos, operadoras e coberturas ainda não foi publicada nesta plataforma.</p>
        <div class="acoes"><a class="btn dark" href="admin.html">Abrir painel administrativo</a></div></div>`;
      return;
    }
    const lst = visiveis();
    S.visiveis = lst;
    const total = lst.length;
    const semLocal = S.filtrados.length - S.filtrados.filter(localizavel).length;
    let corpo;
    if (!S.filtrados.length) {
      corpo = `<div class="vazio"><h3>Nenhuma unidade encontrada</h3><p>Nenhum estabelecimento atende a todos os filtros escolhidos.</p><div class="acoes"><button class="btn dark" type="button" data-acao="limpar">Limpar filtros</button></div></div>`;
    } else if (!total) {
      corpo = `<div class="vazio"><h3>Nada nesta área do mapa</h3><p>Há ${fmtN(S.filtrados.length)} registro(s) com esses filtros em outras regiões${semLocal ? `, ${fmtN(semLocal)} deles sem localização no mapa` : ''}.</p><div class="acoes"><button class="btn dark" type="button" data-acao="enquadrar">Ver todos os registros</button></div></div>`;
    } else {
      corpo = `<ul class="lista">${lst.slice(0, S.limite).map((x, i) => itemHTML(x, i, false)).join('')}</ul>`
        + (total > S.limite ? `<button class="btn ghost sm mais" type="button" data-acao="mais">Mostrar mais ${fmtN(Math.min(60, total - S.limite))}</button>` : '');
    }
    const prev = $('#viewLista .resumo h3 b');
    const aviso = S.area && semLocal ? `<button class="lnk-sl" type="button" data-acao="semlocal">+ ${fmtN(semLocal)} sem localização no mapa</button>` : '';
    if (S.proximos) {
      const P = S.proximos;
      const rot = P.cat ? (ix.categoria.get(P.cat)?.plural || 'Unidades').toLowerCase() : 'unidades';
      v.innerHTML = `<div class="prox-h"><h3>${esc(rot.charAt(0).toUpperCase() + rot.slice(1))} mais próximos de ${esc(P.nome)}</h3><button class="btn ghost sm" type="button" data-acao="sair-prox">${ico('i-back')}Voltar para ${esc(P.nome)}</button>
        <p>Distância em linha reta a partir do centro de referência da cidade. Respeita os filtros de tipo de rede, operadora e plano.</p></div>`
        + (S.filtrados.length ? `<ul class="lista">${S.filtrados.map((e, i) => itemHTML({ e, d: distKm(P.ref, e) }, i, false)).join('')}</ul>`
          : `<div class="vazio"><h3>Nenhuma opção encontrada</h3><p>Não há unidades com coordenadas que atendam aos filtros atuais.</p><div class="acoes"><button class="btn dark" type="button" data-acao="abrir-filtros">Revisar filtros</button></div></div>`);
      return;
    }
    v.innerHTML = cabecalhoCidade() + `<div class="resumo"><h3><b data-v="${prev ? prev.dataset.v : 0}">0</b><span>${total === 1 ? 'unidade' : 'unidades'}</span></h3>
      <div class="ctx">${esc(contexto()) || 'Toda a base'}${aviso ? ' · ' : ''}${aviso}</div>
      <div class="ctrl-row"><label class="toggle"><input type="checkbox" id="tgArea" ${S.area ? 'checked' : ''}>Só a área do mapa</label>
      <select class="sel" id="selOrdem" aria-label="Ordenar"><option value="distancia">Mais próximas</option><option value="nome">Nome (A–Z)</option><option value="cobertura">Mais planos no guia</option></select></div>
      ${pillsFiltro()}</div>${corpo}`;
    $('#selOrdem').value = S.ordem;
    contar($('#viewLista .resumo h3 b'), total);
  }

  /* ================= painel: detalhe ================= */
  const STATUS_LOCAL = {
    documentada_ans_cnes: 'Coordenada cadastral do CNES, com vínculo na ANS',
    documentada_cnes: 'Coordenada cadastral do CNES',
    documentada_operadora: 'Endereço publicado pela operadora',
    geocodificada_revisada: 'Geocodificada a partir do endereço e revisada no painel (aproximada)',
    coordenada_manual_revisada: 'Coordenada informada no painel, com fonte registrada',
    candidata_cnes: 'Filial candidata localizada no CNES',
    sem_correspondencia_segura: 'Sem localização segura',
    endereco_cnes_sem_coordenada_plausivel: 'Endereço do CNES sem coordenada plausível'
  };

  function abrirDetalhe(id, { voar = true } = {}) {
    const e = ix.estab.get(id);
    if (!disponivel(e)) return;
    S.sel = id;
    realcarPin(id, false);
    marcarSelecionado();
    renderDetalhe(e);
    trocarView('detalhe');
    if (mobile() && sheet.estado === 'min') definirSheet('mid');
    if (voar && map && localizavel(e)) {
      map.flyTo({ center: [e.lng, e.lat], zoom: Math.max(map.getZoom(), (cfg.mapa.cluster_zoom_max || 15) + 1.2), offset: offsetMapa(), speed: 1.4, essential: true });
    } else if (map && localizavel(e) && !map.getBounds().contains([e.lng, e.lat])) {
      map.easeTo({ center: [e.lng, e.lat], offset: offsetMapa() });
    }
    if (e._parcial) {
      detalharUF(e.uf).then(() => { if (S.sel === id) renderDetalhe(ix.estab.get(id)); })
        .catch(() => { if (S.sel === id) { const b = $('#detCarregando'); if (b) b.innerHTML = '<p class="muted" style="margin:0">Não foi possível carregar a ficha completa agora.</p>'; } });
    }
    salvarURL();
  }
  function fecharDetalhe() {
    S.sel = null;
    marcarSelecionado();
    trocarView(S.modo);
    renderPainel();
    salvarURL();
  }

  /* ---------- situação dos dados (confirmado × documentado × pendente) ---------- */
  const COB_CONFIRMADA = new Set(['confirmada', 'validada', 'cobertura_confirmada']);
  const FONTE_PROPRIA = [/nossas-instalacoes/i, /nossas-unidades/i, /hapvida\.com\.br\/unidades/i, /hapvida-expansao-novas-unidades-inauguradas-2025/i];
  const fmtComp = (c) => String(c || '').replace(/^(\d{4})(\d{2})$/, '$2/$1');

  function infoRede(e) {
    const v = e.fontes_vinculo_ans || [];
    if (v.length) {
      const propria = v.some((x) => /pr[óo]prio/i.test(x.tipo_prestador || ''));
      const contratual = v.some((x) => /contratualizado/i.test(x.tipo_prestador || ''));
      const comp = [...new Set(v.map((x) => fmtComp(x.competencia)).filter(Boolean))].join(', ');
      return { rotulo: propria ? 'Rede própria' : contratual ? 'Rede credenciada' : 'Tipo de rede a confirmar', status: 'Registrado na ANS', cls: 'reg', confirmado: true,
        base: `Vínculo informado pela operadora no cadastro de prestadores da ANS${comp ? ` (competência ${comp})` : ''}, como "${[...new Set(v.map((x) => x.tipo_prestador).filter(Boolean))].join('", "')}".` };
    }
    if (e.rede === 'propria' && FONTE_PROPRIA.some((r) => r.test(e.fonte || '')))
      return { rotulo: 'Rede própria', status: 'Publicado pela operadora', cls: 'reg', confirmado: true, base: 'Unidade listada pela operadora entre as suas unidades próprias.' };
    if (/^documentada_na_linha_metais/.test(e.status_cobertura || ''))
      return { rotulo: 'Tipo de rede a confirmar', status: 'Documentado no guia · a confirmar', cls: 'doc', confirmado: false, base: 'Unidade listada no guia; não identifica se rede própria ou credenciada externa.' };
    if (e._parcial && e.rede !== 'pendente') {
      return e.rede === 'propria' ? { rotulo: 'Rede própria', status: 'Carregando…', cls: 'doc', confirmado: false, base: '' } : { rotulo: 'Rede credenciada', status: 'Carregando…', cls: 'doc', confirmado: false, base: '' };
    }
    return { rotulo: 'Vínculo não confirmado', status: 'Pendente de validação', cls: 'pend', confirmado: false, base: 'Não há registro na ANS nem documento que confirme o vínculo desta unidade com a operadora.' };
  }

  function planosDe(e) {
    const cobs = ix.prodPorEstab.get(e.id) || new Map();
    return [...cobs.entries()].map(([pid, c]) => {
      const p = ix.produto.get(pid);
      const conf = COB_CONFIRMADA.has(c.status_validacao); const ans = c.status_validacao === 'vinculo_ans_produto_ativo';
      return { id: pid, nome: p.nome, operadora: nomeOper(p.operadora_id), tipos: c.tipos.map((t) => FMData.TIPOS_COBERTURA[t] || t).join(', '), observacao: c.observacao,
        status: conf ? 'Cobertura confirmada' : ans ? 'Vínculo por produto ANS · a conferir' : 'Documentado no guia · a confirmar', cls: conf ? 'reg' : ans ? 'reg-ans' : 'doc' };
    }).sort((a, b) => coll.compare(a.nome, b.nome));
  }

  function textoLocal(e) {
    if (e._coordSuspeita) return e.verificacao_geografica === "fora_municipio" ? "Coordenada fora da malha municipal de referência. O ponto está oculto até validação; o endereço informado continua na ficha." : `Coordenada a ${fmtN(e._coordSuspeita)} km do centro de referência de ${e.cidade || "município"}, pendente de validação. Não exibida no mapa.`;
    return STATUS_LOCAL[e.status_localizacao] || (localizavel(e) ? 'Localização informada na base' : 'Sem localização no mapa');
  }
  function enderecoCompleto(e) {
    if (e.logradouro) {
      const cep = e.cep ? `CEP ${String(e.cep).replace(/(\d{5})(\d{3})/, '$1-$2')}` : '';
      return [`${e.logradouro}${e.numero ? ', ' + e.numero : ''}${e.complemento ? ' – ' + e.complemento : ''}`, e.bairro, e.cidade && `${e.cidade} – ${e.uf}`, cep].filter(Boolean).join(', ');
    }
    return e.endereco_original || [e.bairro, e.cidade && `${e.cidade} – ${e.uf}`].filter(Boolean).join(', ');
  }
  const horarioDe = (e) => e.horario || (e.atendimento_24h ? 'Atendimento 24 horas' : '') || (e.horario_cnes ? e.horario_cnes.replace(/\s*\(cadastro CNES\)/i, '') + ' (CNES, a confirmar)' : '');

  const campo = (icone, rotulo, valor) => `<div class="campo">${ico(icone)}<div><b>${esc(rotulo)}</b>${valor ? esc(valor) : '<span class="ni">Não informado na base</span>'}</div></div>`;

  function blocoPlanos(e) {
    const ps = planosDe(e);
    const obsComum = ps.length > 1 && ps.every((p) => p.observacao && p.observacao === ps[0].observacao) ? ps[0].observacao : '';
    const foco = new Set([...(S.modo === 'comparar' ? S.cmp : []), ...S.produtos]);
    const ordem=[...ps].sort((a,b)=>Number(foco.has(b.id))-Number(foco.has(a.id))||coll.compare(a.nome,b.nome));
    const cardPlano=p=>`<div class="prod ${foco.has(p.id) ? 'foco' : ''}"><div class="prod-t"><b>${esc(p.nome)}</b><span class="st ${p.cls}">${esc(p.status)}</span></div>
      ${p.tipos ? `<span class="tipos">${p.tipos.split(', ').map(t=>`<span class="tp">${esc(t)}</span>`).join('')}</span>` : ''}
      ${p.observacao && !obsComum ? `<small class="muted obs">${esc(p.observacao)}</small>` : ''}</div>`;
    const corpo = ps.length ? `<div class="oper"><div class="oper-h"><i></i>${esc(ps[0].operadora)}<small>${ps.length} plano${ps.length > 1 ? 's' : ''}</small></div>
      ${obsComum ? `<div class="prod obs-comum"><small class="muted obs">${esc(obsComum)}</small></div>` : ''}
      ${ordem.slice(0,20).map(cardPlano).join('')}${ordem.length>20 ? `<details><summary class="btn ghost sm" style="margin:10px">Ver mais ${fmtN(ordem.length-20)} planos</summary>${ordem.slice(20).map(cardPlano).join('')}</details>` : ''}</div>`
      : `<p class="muted" style="margin:0;font-size:13.5px">Nenhum plano documentado para esta unidade. ${e.fontes_vinculo_ans?.length ? 'O vínculo genérico da operadora não comprova cobertura de plano.' : ''}</p>`;
    return `<div class="bloco"><h3>Planos atendidos <small class="muted" style="font:500 12px Inter,sans-serif">vínculo por produto ANS ou guia</small> <span class="cnt">${fmtN(ps.length)}</span></h3>${corpo}</div>`;
  }

  function blocoANS(e) {
    if (!e.fontes_vinculo_ans?.length) return '';
    return `<div class="bloco"><h3>Vínculo registrado na ANS <span class="cnt">${e.fontes_vinculo_ans.length}</span></h3>
      ${e.fontes_vinculo_ans.map((v) => `<div class="ans"><div class="ans-h"><b>${esc(v.operadora || 'Operadora')}</b><span class="st reg">${esc(v.tipo_prestador || 'Prestador')}</span></div>
        <small class="muted">${[v.registro_ans && `Registro ANS ${v.registro_ans}`, v.tipo_contrato && v.tipo_contrato !== 'Não informado' && `Contrato ${v.tipo_contrato.toLowerCase()}`, v.competencia && `Competência ${fmtComp(v.competencia)}`].filter(Boolean).map(esc).join(' · ')}</small></div>`).join('')}
      <p class="muted small-n">Estes são vínculos da operadora. Os vínculos por registro de produto, quando disponíveis, aparecem separadamente na seção de planos; confirme contrato e serviços.</p></div>`;
  }

  function renderDetalhe(e) {
    const cat = ix.categoria.get(e.categoria);
    const endereco = enderecoCompleto(e);
    const r = S.ref;
    const dist = r && localizavel(e) ? `${fmtDist(distKm(r, e))} ${r.tipo === 'voce' ? 'de você' : r.tipo === 'cidade' ? 'de ' + r.rotulo : 'do endereço buscado'}` : '';
    const tel = (e.telefone || '').replace(/\D/g, '');
    const rotas = `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}`;
    const rd = infoRede(e);
    const filiais = (e.filiais_candidatas_ids || []).filter((id) => ix.estab.has(id));
    const parcial = e._parcial;
    const local = textoLocal(e);
    $('#viewDetalhe').innerHTML = `
      <div class="det-top"><button class="ibtn" type="button" data-acao="voltar" aria-label="Voltar">${ico('i-back')}</button><span class="tit">${S.modo === 'comparar' ? 'Comparar planos' : S.proximos ? 'Opções mais próximas' : 'Rede de atendimento'}</span></div>
      <div class="det-hero" style="--c:${esc(corCat(e.categoria))}"><span class="gl">${ico(glifo(e.categoria))}</span>
        <div class="cat">${esc(cat?.nome || e.categoria)}${seloRede(e)}${e.atendimento_24h ? '<span class="tag24" style="margin:0;color:#fff;background:rgba(255,255,255,.18)">24h</span>' : ''}</div>
        <h2>${esc(e.nome)}</h2><div class="end">${esc(endereco || 'Endereço não informado')}${dist ? `<br><b style="color:#fff">${esc(dist)}</b>` : ''}</div></div>
      ${fotoLocal(e) ? `<figure class="foto-unidade"><img src="${esc(fotoLocal(e))}" alt="Imagem institucional de ${esc(e.nome)}" loading="eager"><figcaption>${esc((e.foto_tipo_fonte === 'book_operadora' ? e.foto_fonte : e.foto_autor) || (e.foto_tipo_fonte === 'operadora_oficial' ? 'Hapvida — Relações com Investidores' : e.foto_tipo_fonte === 'Anahp_perfil_institucional' ? 'Anahp — perfil institucional' : 'Imagem institucional'))}${e.foto_licenca ? ' · ' + esc(e.foto_licenca) : ''} · ${e.foto_fonte?.startsWith('https://') ? `<a href="${esc(e.foto_fonte)}" target="_blank" rel="noopener">Ver fonte</a>` : 'Fonte documental'}</figcaption></figure>` : (!parcial && e.categoria === 'hospital' ? `<p class="foto-ausente">Foto da unidade ainda não localizada. <a href="https://www.google.com/search?tbm=isch&amp;q=${encodeURIComponent(e.nome+" "+e.cidade+" "+e.uf+" fachada")}" target="_blank" rel="noopener">Pesquisar foto</a></p>` : '')}
      <div class="det-acoes">
        ${podeRota(e) ? `<a class="acao" href="${rotas}" target="_blank" rel="noopener">${ico('i-route')}Rota</a>` : `<span class="acao" aria-disabled="true">${ico('i-route')}Sem rota</span>`}
        <a class="acao" href="${tel ? 'tel:' + tel : '#'}" aria-disabled="${!tel}">${ico('i-phone')}Ligar</a>
        <button class="acao" type="button" data-acao="share-u">${ico('i-share')}Link</button>
        <button class="acao" type="button" data-acao="pdf-u" ${parcial ? 'aria-disabled="true"' : ''}>${ico('i-pdf')}PDF</button>
      </div>
      ${parcial ? `<div class="bloco" id="detCarregando"><div class="skel"></div><div class="skel" style="height:44px"></div></div>` : `
      <div class="bloco"><h3>Dados da unidade</h3><div class="campos">
        ${campo('i-pin', 'Endereço completo', endereco)}
        ${campo('i-phone', 'Telefone', e.telefone)}
        ${campo('i-clock', 'Horário de funcionamento', horarioDe(e))}
        ${campo('i-list', 'Especialidades', (e.especialidades || []).join(', '))}
        ${campo('i-list', 'Serviços documentados', (e.servicos || []).join(', '))}
        ${e.servicos_cnes?.length ? (e.servicos_cnes.length > 6 ? `<div class="campo">${ico('i-list')}<div><b>Serviços e classificações no CNES (não comprovam cobertura nem agenda)</b>${esc(e.servicos_cnes.slice(0, 6).join('; '))}<details class="mais-cnes"><summary>Ver todos os ${fmtN(e.servicos_cnes.length)} itens</summary>${esc(e.servicos_cnes.slice(6).join('; '))}</details></div></div>` : campo('i-list','Serviços e classificações no CNES (não comprovam cobertura nem agenda)',e.servicos_cnes.join('; '))) : ''}
        ${campo('i-info', 'CNES', e.cnes)}
        <div class="campo">${ico('i-locate')}<div><b>Localização</b>${esc(local)}${podeRota(e) ? `<br><a href="${rotas}" target="_blank" rel="noopener">Abrir rota no Google Maps</a>` : `<br><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([e.nome,endereco,e.cidade,e.uf].filter(Boolean).join(", "))}" target="_blank" rel="noopener">Pesquisar endereço no Google Maps (validar)</a>`}</div></div>
      </div></div>
      <div class="bloco"><h3>Rede</h3><div class="ans"><div class="ans-h"><b>${esc(rd.rotulo)}</b><span class="st ${rd.cls}">${esc(rd.status)}</span></div><small class="muted">${esc(rd.base)}</small></div></div>
      ${blocoPlanos(e)}
      ${blocoANS(e)}`}
      ${filiais.length ? `<div class="bloco"><h3>Possíveis filiais <span class="cnt">${filiais.length}</span></h3><p class="muted small-n" style="margin-top:0">O guia não identifica qual endereço está incluído. Estas filiais do CNES são candidatas e não têm cobertura confirmada.</p>${CAND ? `<ul class="lista" style="padding:0">${filiais.map((id) => itemHTML({ e: ix.estab.get(id), d: null }, 0, false)).join('')}</ul>` : `<a class="btn ghost sm" href="?candidatas=1&u=${encodeURIComponent(e.id)}">Conferir filiais no mapa</a>`}</div>` : ''}
      <div class="nota">${ico('i-info')}<span>${e.fonte ? `Fonte: ${esc(fontesCurtas(e.fonte))}. ` : ''}${e.atualizado_em ? `Atualizado em ${esc(e.atualizado_em)}. ` : ''}${preliminar(e) ? 'Registro preliminar, sem confirmação do funcionamento atual. ' : ''}${e.nota_localizacao ? esc(e.nota_localizacao) + ' ' : ''}Confirme o número ANS do produto, condições contratuais, serviços e funcionamento com a operadora antes de orientar o cliente.</span></div>
      <div class="det-cta"><button class="btn primary block" type="button" data-acao="pdf-u" ${parcial ? 'disabled' : ''}>${ico('i-pdf')}Baixar PDF desta unidade</button></div>`;
    if (!parcial) $('#viewDetalhe').scrollTop = 0;
  }
  const fontesCurtas = (f) => String(f || '').split(/;\s*/).map((x) => x.replace(/^https?:\/\/(www\d?\.)?/, '').split('/')[0]).filter((v, i, a) => v && a.indexOf(v) === i).join(', ');

  /* ---------- PDF ---------- */
  function ctxPDF() {
    const m = manif || {};
    const d = String(m.atualizado_em || '').slice(0, 10).split('-');
    return { base: { versao: m.versao_dados || '—', data: d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : (m.atualizado_em || '—') } };
  }
  function fichaPDF(e) {
    const rd = infoRede(e);
    const ps = planosDe(e);
    const obsComum = ps.length > 1 && ps.every((p) => p.observacao && p.observacao === ps[0].observacao) ? ps[0].observacao : '';
    return {
      nome: e.nome, categoria: nomeCat(e.categoria), cor: corCat(e.categoria), cidade: e.cidade, uf: e.uf,
      endereco: enderecoCompleto(e), telefone: e.telefone, horario: horarioDe(e), cnes: e.cnes,
      especialidades: e.especialidades || [], servicos: [...(e.servicos || []), ...(e.servicos_cnes || []).slice(0, 8).map(v => 'CNES: ' + v), ...((e.servicos_cnes || []).length > 8 ? ['Mais classificações cadastrais na ficha do França Maps.'] : [])], rede: rd,
      localizacao: textoLocal(e),
      rota: podeRota(e) ? `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}` : '', coord: localizavel(e) ? `${e.lat.toFixed(6)}, ${e.lng.toFixed(6)}` : '',
      planos: (S.produtos.size ? [...ps].sort((x, y) => Number(S.produtos.has(y.id)) - Number(S.produtos.has(x.id))) : ps).map((p) => { const pr = ix.produto.get(p.id) || {}; return { nome: String(p.nome).split(' · ANS ')[0], operadora: p.operadora, tipos: p.tipos, status: p.status, cls: p.cls, registro: pr.registro_ans || '', contratacao: pr.tipo_contratacao || '', abrangencia: pr.abrangencia || '', filtrado: S.produtos.has(p.id) }; }), planosObs: obsComum || (ps.length === 1 ? ps[0].observacao : ''),
      planosCurto: ps.length ? (S.produtos.size ? ps.filter(p=>S.produtos.has(p.id)).map(p=>p.nome).join('; ') : `${ps.filter(p=>p.cls==='reg-ans').length} vínculos ANS; ${ps.filter(p=>p.cls==='doc').length} no guia (consulte ficha)`) : '',
      foto: fotoLocal(e), fotoCredito: e.foto_autor || e.foto_fonte || '',
      ans: (e.fontes_vinculo_ans || []).map((v) => ({ operadora: v.operadora || '', registro: v.registro_ans || '', tipo: v.tipo_prestador || '', contrato: v.tipo_contrato || '', competencia: fmtComp(v.competencia) })),
      fontes: fontesCurtas(e.fonte)
    };
  }
  let gerando = false;
  async function pdfUnidade(id) {
    const e = ix.estab.get(id);
    if (!e || gerando) return;
    gerando = true;
    toast('Gerando o PDF da unidade…', 'i-pdf', 2200);
    try {
      if (e._parcial) await detalharUF(e.uf);
      await FMPdf.unidade(fichaPDF(ix.estab.get(id)), ctxPDF());
    } catch (err) { console.error(err); toast('Não foi possível gerar o PDF agora.', 'i-info', 4000); }
    gerando = false;
  }
  function textoFiltros() {
    const p = [];
    p.push(S.categorias.size === D.categorias.length ? 'todas as categorias' : [...S.categorias].map((c) => ix.categoria.get(c).plural).join(', '));
    p.push(S.redes.size === ORDEM_REDE.length ? 'todos os tipos de rede' : [...S.redes].map((r) => REDES[r].nome).join(', '));
    if (S.operadoras.size) p.push('operadora: ' + [...S.operadoras].map(nomeOper).join(', '));
    if (S.produtos.size) p.push('plano: ' + [...S.produtos].map((x) => ix.produto.get(x).nome).join(', '));
    return p.join(' · ');
  }
  async function pdfCidade() {
    if (!S.cidade || gerando) return;
    const c = ix.cidade.get(S.cidade);
    gerando = true;
    const btn = $('[data-acao="pdf-cidade"]');
    if (btn) { btn.disabled = true; btn.lastChild.textContent = ' Preparando…'; }
    try {
      await detalharUF(c.uf);
      const lista = filtrar();
      const grupos = D.categorias.map((cat) => ({ nome: cat.plural, cor: cat.cor, itens: lista.filter((e) => e.categoria === cat.id).sort((a, b) => coll.compare(a.nome, b.nome)).map(fichaPDF) })).filter((g) => g.itens.length);
      const confirmadas = lista.some((e) => planosDe(e).some((p) => p.cls === 'reg'));
      await FMPdf.rede({ cidade: rotuloCidade(c), uf: c.uf, filtros: textoFiltros(), grupos, total: lista.length, confirmadas }, ctxPDF(),
        (k) => { if (btn) btn.lastChild.textContent = ` Gerando ${Math.round(k * 100)}%`; });
      toast('PDF da rede baixado');
    } catch (err) { console.error(err); toast('Não foi possível gerar o PDF agora.', 'i-info', 4000); }
    gerando = false;
    renderPainel();
  }

  /* ================= painel: comparar ================= */
  function renderComparar() {
    if (S.modo !== 'comparar') return;
    const v = $('#viewComparar');
    if (!D.produtos.length) {
      v.innerHTML = `<div class="vazio">${ARTE_VAZIA}<h3>Comparação indisponível</h3><p>Nenhum plano foi publicado na base ainda.</p></div>`;
      return;
    }
    const busca = norm(S.cmpBusca);
    const grupos = [...ix.prodPorOper.entries()].map(([oid, ps]) => [oid, ps.filter((p) => p.ativo !== false && (S.cmp.includes(p.id) || !busca || norm(p.nome + ' ' + nomeOper(oid) + ' '+(p.aliases_comerciais||[]).join(' ')).includes(busca))).sort((a,b)=>Number(S.cmp.includes(b.id))-Number(S.cmp.includes(a.id))).slice(0,100)]).filter(([, ps]) => ps.length)
      .sort((a, b) => coll.compare(nomeOper(a[0]), nomeOper(b[0])));
    const universo = baseLocal(false);
    const opcoes = grupos.map(([oid, ps]) => `<div class="cmp-op">${esc(nomeOper(oid))}</div>` + ps.map((p) => {
      const on = S.cmp.includes(p.id);
      const n = universo.filter((e) => cobre(p.id, e.id)).length;
      return `<button class="cmp-opt" type="button" role="checkbox" aria-checked="${on}" data-cmp="${esc(p.id)}" style="--pc:${on ? corCmp(p.id) : '#081D36'}"><span class="bx">${ico('i-check')}</span><span>${esc(p.nome)}</span><small>${fmtN(n)} unid.</small></button>`;
    }).join('')).join('') || `<p class="muted" style="padding:10px">Nenhum plano encontrado.</p>`;

    let res = '';
    if (S.cmp.length >= 2) {
      const sets = S.cmp.map((p) => new Set(universo.filter((e) => cobre(p, e.id)).map((e) => e.id)));
      const uniao = new Set(sets.flatMap((s) => [...s]));
      const comum = [...sets[0]].filter((id) => sets.every((s) => s.has(id)));
      const maxN = Math.max(1, ...sets.map((s) => s.size));
      const excl = sets.map((s, i) => [...s].filter((id) => sets.every((o, j) => j === i || !o.has(id))).length);
      const barras = S.cmp.map((p, i) => {
        const tot = sets[i].size, ex = excl[i];
        return `<div style="--pc:${corCmp(p)}"><div class="barra-l"><span>${esc(ix.produto.get(p).nome)}</span><span>${fmtN(tot)}</span></div>
          <div class="barra"><i class="ex" style="width:${ex / maxN * 100}%"></i><i class="co" style="width:${(tot - ex) / maxN * 100}%"></i></div>
          <small class="muted">${fmtN(ex)} exclusiva${ex === 1 ? '' : 's'} · ${fmtN(tot - ex)} compartilhada${tot - ex === 1 ? '' : 's'}</small></div>`;
      }).join('');
      const cats = D.categorias.filter((c) => S.categorias.has(c.id));
      const matriz = `<div class="scroll"><table class="matriz"><thead><tr><th>Plano</th>${cats.map((c) => `<th>${esc(c.plural)}</th>`).join('')}</tr></thead><tbody>
        ${S.cmp.map((p, i) => `<tr><td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${corCmp(p)};margin-right:6px"></span>${esc(ix.produto.get(p).nome)}</td>${cats.map((c) => `<td><b>${fmtN([...sets[i]].filter((id) => ix.estab.get(id).categoria === c.id).length)}</b></td>`).join('')}</tr>`).join('')}
        </tbody></table></div>`;
      const segs = [['todas', 'Todas'], ['comum', 'Em comum'], ...S.cmp.map((p) => [p, 'Só ' + ix.produto.get(p).nome.split(' · ')[0]])];
      const lst = visiveis();
      S.visiveis = lst;
      res = `<div class="cmp-res">
        <div class="kpis"><div class="kpi hot"><b>${fmtN(comum.length)}</b><small>registros em comum a ${S.cmp.length === 2 ? 'ambos' : 'todos'}</small></div><div class="kpi"><b>${fmtN(uniao.size)}</b><small>registros na lista combinada</small></div></div>
        <h3 style="font-size:16px;margin:0 0 12px">Tamanho da rede documentada</h3><div class="barras">${barras}</div>
        <h3 style="font-size:16px;margin:0 0 6px">Por categoria</h3>${matriz}
        <h3 style="font-size:16px;margin:6px 0 4px">Unidades ${S.area ? 'na área do mapa' : ''} <span class="muted" style="font:500 13px Inter">${fmtN(lst.length)}</span></h3>
        <div class="seg-f" role="group" aria-label="Filtrar unidades da comparação">${segs.map(([k, n]) => `<button type="button" data-seg="${esc(k)}" aria-pressed="${S.cmpFiltro === k}">${esc(n)}</button>`).join('')}</div>
        <label class="toggle" style="margin:6px 0"><input type="checkbox" id="tgArea" ${S.area ? 'checked' : ''}>Só a área do mapa</label>
        </div><ul class="lista" style="padding-top:0">${lst.slice(0, S.limite).map((x, i) => itemHTML(x, i, true)).join('')}</ul>
        ${lst.length > S.limite ? `<button class="btn ghost sm mais" type="button" data-acao="mais">Mostrar mais</button>` : ''}
`;
    }
    const foco = document.activeElement?.id === 'cmpBusca';
    const aberto = $('#viewComparar .cmp-pick')?.open;
    v.innerHTML = `<div class="cmp-intro"><h3>Compare as redes</h3><p>Escolha de dois a ${MAX_CMP} planos para comparar os registros por produto ANS ou guia documental. A cobertura atual deve ser confirmada${S.cidade ? ' em ' + esc(ix.cidade.get(S.cidade)?.nome || '') : ''}.</p></div>
      ${S.cmp.length ? `<div class="cmp-sel">${S.cmp.map((p) => `<span class="cmp-chip" style="--pc:${corCmp(p)}">${esc(ix.produto.get(p).nome)}<button type="button" data-cmp="${esc(p)}" aria-label="Remover ${esc(ix.produto.get(p).nome)}">${ico('i-x')}</button></span>`).join('')}</div>` : ''}
      <details class="cmp-pick" ${S.cmp.length < 2 || aberto ? 'open' : ''}><summary class="btn ghost sm" style="margin:8px 18px;list-style:none">${S.cmp.length < 2 ? 'Escolher planos' : 'Alterar planos'}</summary>
      <div class="cmp-busca">${ico('i-search')}<input id="cmpBusca" type="search" placeholder="Buscar nome, modalidade ou ANS" value="${esc(S.cmpBusca)}" aria-label="Buscar plano"></div>
      <div class="cmp-opts">${opcoes}</div><p class="muted small-n" style="padding:0 18px">Até 100 opções por operadora; refine pelo nome ou número ANS.</p></details>${res}`;
    if (foco) { const i = $('#cmpBusca'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }

  function renderLegenda() {
    const l = $('#legenda');
    if (S.modo === 'comparar' && S.cmp.length >= 2) {
      l.hidden = false; l.className = 'legenda';
      l.innerHTML = `<b>Planos documentados</b>${S.cmp.map((p) => `<div style="--pc:${corCmp(p)}"><i></i>${esc(ix.produto.get(p).nome)}</div>`).join('')}<div class="muted" style="margin-top:4px">Ponto cheio = vínculo documental</div>`;
    } else if (D.estabelecimentos.length && !mobile()) {
      l.hidden = false; l.className = 'legenda rede-leg';
      l.innerHTML = `<b>Tipo de rede</b>${ORDEM_REDE.map((r) => `<button type="button" data-leg="${r}" aria-pressed="${S.redes.has(r)}"><img src="${iconeURL('clinica', r)}" width="18" height="22" alt="">${esc(REDES[r].nome)}</button>`).join('')}`;
    } else l.hidden = true;
  }

  /* ================= views e abas ================= */
  function trocarView(qual) {
    const alvo = { lista: '#viewLista', comparar: '#viewComparar', detalhe: '#viewDetalhe' }[qual];
    $$('.view').forEach((v) => v.dataset.ativa = String('#' + v.id === alvo));
  }
  function trocarModo(modo) {
    if (S.modo === modo && !S.sel) return;
    S.modo = modo; S.sel = null; S.cmpFiltro = 'todas';
    $('#painel').dataset.modo = modo;
    $$('.tab').forEach((t) => t.setAttribute('aria-selected', t.dataset.modo === modo));
    trocarView(modo);
    mudou();
  }
  function renderPainel() {
    if (S.sel && disponivel(ix.estab.get(S.sel))) renderDetalhe(ix.estab.get(S.sel));
    if (S.modo === 'lista') renderLista(); else renderComparar();
  }
  function renderTudo() {
    $('#painel').dataset.modo = S.modo;
    $$('.tab').forEach((t) => t.setAttribute('aria-selected', t.dataset.modo === S.modo));
    trocarView(S.sel ? 'detalhe' : S.modo);
    S.filtrados = filtrar();
    renderChips();
    renderPainel();
    renderLegenda();
  }
  function mudou() {
    if (map && map.getSource && map.getSource('u')) atualizarFonte(); else S.filtrados = filtrar();
    renderLocal();
    renderChips();
    renderPainel();
    renderLegenda();
    if (filtrosAberto()) renderFiltros();
    salvarURL();
  }
  function enquadrar(lista = S.filtrados) {
    const l = lista.filter(localizavel);
    if (!l.length || !map) return;
    const b = new maplibregl.LngLatBounds();
    l.forEach((e) => b.extend([e.lng, e.lat]));
    map.fitBounds(b, { padding: paddingMapa(), maxZoom: 15, duration: 800 }); /* fitBounds não fixa o padding */
  }

  /* ================= filtros (modal) ================= */
  const filtrosAberto = () => !$('#mFiltros').hidden;
  function abrirFiltros() { renderFiltros(); abrirModal('#mFiltros'); }
  function renderFiltros() {
    const estados = (D.localidades.estados || []).slice().sort((a, b) => coll.compare(a.nome, b.nome));
    const cidades = (D.localidades.cidades || []).filter((c) => !S.uf || c.uf === S.uf).sort((a, b) => coll.compare(a.nome, b.nome));
    const opsAtivas = D.operadoras.filter((o) => o.ativo !== false).sort((a, b) => coll.compare(nomeOper(a.id), nomeOper(b.id)));
    const baseIDs = new Set(baseLocal(true).map(e=>e.id));
    const prodLocal = p => [...(ix.estabPorProd.get(p.id) || [])].some(id=>baseIDs.has(id));
    const buscaPlano = norm(S.filtroBusca);
    const codigoBusca = /^[\d.\/\-\s]+$/.test(S.filtroBusca) ? S.filtroBusca.replace(/\D/g,'') : '';
    const prodsTodos = D.produtos.filter(p=>p.ativo !== false && (!S.operadoras.size || S.operadoras.has(p.operadora_id)) && (S.produtos.has(p.id) || ((!S.cidade && !S.uf || prodLocal(p)) && (!S.filtroContrato || p.tipo_contratacao === S.filtroContrato) && (!buscaPlano || (codigoBusca && String(p.registro_ans||'').includes(codigoBusca)) || norm(p.nome+' '+p.registro_ans+' '+p.tipo_contratacao+' '+(p.aliases_comerciais||[]).join(' ')).includes(buscaPlano)))))
      .sort((a,b)=>Number(S.produtos.has(b.id))-Number(S.produtos.has(a.id)) || coll.compare(a.nome,b.nome));
    const prods=prodsTodos.slice(0,100);
    const contratos=[...new Set(D.produtos.map(p=>p.tipo_contratacao).filter(Boolean))].sort(coll.compare);
    const produtosComerciais=buscaPlano ? catalogoComercial.filter(x=>x.ativo && (!S.uf || x.uf===S.uf) && (!S.cidade || x.cidade_id===S.cidade || (integradaGO(S.cidade)&&integradaGO(x.cidade_id))) && norm(x.nome+' '+x.sku+' '+x.registro_ans).includes(buscaPlano)).slice(0,12) : [];
    const catalogoHTML=produtosComerciais.length ? `<div class="catalogo-cotador"><b>Catálogo do Cotador França</b>${produtosComerciais.map(x=>`<div class="catalogo-item">${esc(x.nome)}<small>${esc(x.cidade)} — ${x.produto_id ? 'Registro ANS '+esc(x.registro_ans) : 'Código ANS pendente · não filtra cobertura'}</small>${x.produto_id ? `<a href="?sku=${encodeURIComponent(x.sku)}">Consultar rede</a>` : ''}</div>`).join('')}</div>` : '';

    const base = baseLocal(false);
    const porRede = {};
    D.estabelecimentos.forEach((e) => { if (disponivel(e) && S.categorias.has(e.categoria) && (!S.uf || e.uf === S.uf) && cidadeAbrangida(e.cidade_id)) porRede[e.rede] = (porRede[e.rede] || 0) + 1; });
    const chk = (tipo, id, nome, on, sub) => `<button type="button" class="cmp-opt" role="checkbox" aria-checked="${on}" data-f="${tipo}" data-v="${esc(id)}" style="--pc:#F97316"><span class="bx">${ico('i-check')}</span><span>${esc(nome)}${sub ? `<br><small class="muted" style="margin:0">${esc(sub)}</small>` : ''}</span></button>`;
    $('#filtrosBody').innerHTML = `
      <p class="muted" style="font-size:13px;margin:0 0 14px">Estado e cidade ficam nos seletores em destaque no topo da tela.</p>
      <div class="fgrp"><b>Tipo de rede</b><div class="ops">${ORDEM_REDE.map((r) => chk('rede', r, REDES[r].nome, S.redes.has(r), `${fmtN(porRede[r] || 0)} registros`)).join('')}</div></div>
      <div class="fgrp"><b>Tipo de estabelecimento</b><div class="ops">${D.categorias.map((c) => chk('cat', c.id, c.plural, S.categorias.has(c.id))).join('')}</div></div>
      <div class="fgrp"><b>Operadora</b><div class="ops">${opsAtivas.map((o) => chk('op', o.id, nomeOper(o.id), S.operadoras.has(o.id), 'Vínculo registrado na ANS ou plano no guia')).join('')}</div></div>
      <div class="fgrp"><b>Plano</b><div class="cmp-busca"><input id="fBuscaPlano" type="search" placeholder="Buscar nome ou número ANS" value="${esc(S.filtroBusca)}" aria-label="Buscar plano"></div><select id="fContrato" aria-label="Modalidade de contratação" style="width:100%;margin:5px 0 8px"><option value="">Todas as modalidades</option>${contratos.map(c=>`<option value="${esc(c)}" ${S.filtroContrato===c?'selected':''}>${esc(c)}</option>`).join('')}</select><div class="ops">${prods.map((p) => chk('prod', p.id, p.nome, S.produtos.has(p.id), nomeOper(p.operadora_id))).join('')}</div><p class="muted" style="font-size:12px;margin:6px 0 0">${prodsTodos.length>100 ? 'Mostrando 100 de '+fmtN(prodsTodos.length)+' produtos; refine a busca. ' : ''}O filtro por plano usa vínculos por registro ANS ou guia documental. Confirme o contrato e a disponibilidade. O vínculo genérico da operadora não basta.</p>${catalogoHTML}</div>
      <p class="muted" style="font-size:13px;margin:0">${fmtN(base.length)} registros com os filtros atuais · ${fmtN(base.filter(localizavel).length)} no mapa.</p>`;
  }

  /* ================= busca ================= */
  let sugs = [], sugIdx = -1, geoCtl = null;
  const inpBusca = () => $('#busca');

  function marcar(txt, q) {
    const t = esc(txt);
    if (!q) return t;
    const i = norm(txt).indexOf(norm(q));
    if (i < 0) return t;
    return esc(txt.slice(0, i)) + '<mark>' + esc(txt.slice(i, i + q.length)) + '</mark>' + esc(txt.slice(i + q.length));
  }

  function sugerir() {
    const q = inpBusca().value.trim();
    $('#buscaLimpar').hidden = !q;
    if (!q) return fecharSugs();
    const nq = norm(q), toks = nq.split(/\s+/).filter(Boolean);
    sugs = [];
    const cep = q.replace(/\D/g, '');
    if (/^\d{5}-?\d{3}$/.test(q.trim()) || (cep.length === 8 && /^[\d\s.-]+$/.test(q))) sugs.push({ tipo: 'cep', cep, rotulo: `CEP ${cep.slice(0, 5)}-${cep.slice(5)}`, sub: 'Buscar endereço pelo CEP' });
    (D.localidades.estados || []).filter((e) => norm(e.nome).includes(nq) || e.uf.toLowerCase() === nq).slice(0, 2)
      .forEach((e) => sugs.push({ tipo: 'uf', id: e.uf, rotulo: e.nome, sub: 'Estado' }));
    (D.localidades.cidades || []).filter((c) => norm(c.nome).startsWith(nq) || (nq.length > 3 && norm(c.nome).includes(nq))).sort((a, b) => a.nome.length - b.nome.length).slice(0, 4)
      .forEach((c) => sugs.push({ tipo: 'cidade', id: c.id, rotulo: c.nome, sub: `Município · ${c.uf}` }));
    const achados = [];
    for (const e of D.estabelecimentos) {
      if (disponivel(e) && toks.every((t) => e._busca.includes(t))) { achados.push(e); if (achados.length >= 40) break; }
    }
    achados.sort((a, b) => (norm(a.nome).startsWith(nq) ? 0 : 1) - (norm(b.nome).startsWith(nq) ? 0 : 1)).slice(0, 6)
      .forEach((e) => sugs.push({ tipo: 'estab', id: e.id, rotulo: e.nome, sub: [nomeCat(e.categoria), e.bairro, e.cidade, e.uf].filter(Boolean).join(' · '), cat: e.categoria }));
    if (q.length >= 3 && !sugs.some((s) => s.tipo === 'cep')) sugs.push({ tipo: 'endereco', q, rotulo: `Buscar “${q}” como endereço`, sub: 'Rua, bairro ou ponto de referência' });
    sugIdx = sugs.length ? 0 : -1;
    desenharSugs(q);
  }

  function desenharSugs(q, extra = '') {
    const box = $('#sugestoes');
    const grupo = { cep: 'Endereço', endereco: 'Endereço', geo: 'Endereços encontrados', uf: 'Locais', cidade: 'Locais', estab: 'Estabelecimentos' };
    let ultimo = '';
    box.innerHTML = (sugs.length ? sugs.map((s, i) => {
      const g = grupo[s.tipo] !== ultimo ? `<div class="sug-grupo">${grupo[s.tipo]}</div>` : '';
      ultimo = grupo[s.tipo];
      const gl = s.tipo === 'estab' ? `<span class="gl" style="background:${corCat(s.cat)};color:#fff">${ico(glifo(s.cat))}</span>` : `<span class="gl">${ico(s.tipo === 'endereco' ? 'i-search' : 'i-pin')}</span>`;
      return `${g}<button class="sug" type="button" role="option" id="sug${i}" aria-selected="${i === sugIdx}" data-i="${i}">${gl}<span><b>${s.tipo === 'estab' || s.tipo === 'cidade' ? marcar(s.rotulo, q) : esc(s.rotulo)}</b><small>${esc(s.sub || '')}</small></span></button>`;
    }).join('') : '<div class="sug-vazio">Nenhum resultado. Tente um endereço completo ou um CEP.</div>') + extra;
    box.hidden = false;
    $('#search').setAttribute('aria-expanded', 'true');
    inpBusca().setAttribute('aria-activedescendant', sugIdx >= 0 ? 'sug' + sugIdx : '');
  }
  function fecharSugs() { $('#sugestoes').hidden = true; $('#search').setAttribute('aria-expanded', 'false'); }

  async function geocodificar(q) {
    const g = cfg.geocodificacao;
    const u = new URL(g.url);
    u.searchParams.set('q', q); u.searchParams.set('format', 'jsonv2'); u.searchParams.set('limit', '5');
    u.searchParams.set('countrycodes', g.pais || 'br'); u.searchParams.set('accept-language', 'pt-BR');
    if (g.email_contato) u.searchParams.set('email', g.email_contato);
    if (map) { const b = map.getBounds(); u.searchParams.set('viewbox', [b.getWest() - 1, b.getNorth() + 1, b.getEast() + 1, b.getSouth() - 1].join(',')); }
    geoCtl?.abort(); geoCtl = new AbortController();
    const r = await fetch(u, { signal: geoCtl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('geocodificação');
    return (await r.json()).map((x) => ({ tipo: 'geo', lat: +x.lat, lng: +x.lon, rotulo: x.display_name.split(',').slice(0, 2).join(','), sub: x.display_name.split(',').slice(2, 5).join(',').trim() }));
  }

  async function escolherSug(s) {
    if (!s) return;
    if (s.tipo === 'estab') {
      inpBusca().value = s.rotulo; fecharSugs();
      if (S.modo === 'comparar') trocarModo('lista');
      const e = ix.estab.get(s.id);
      if (!S.categorias.has(e.categoria)) S.categorias.add(e.categoria);
      if (!S.redes.has(e.rede)) S.redes.add(e.rede);
      if ((S.cidade && !cidadeAbrangida(e.cidade_id)) || (S.uf && e.uf !== S.uf)) { S.cidade = ''; S.uf = ''; renderLocal(); }
      S.proximos = null;
      mudou();
      abrirDetalhe(s.id);
    } else if (s.tipo === 'cidade') {
      inpBusca().value = ''; fecharSugs(); $('#buscaLimpar').hidden = true;
      selecionarCidade(s.id);
    } else if (s.tipo === 'uf') {
      inpBusca().value = ''; fecharSugs(); $('#buscaLimpar').hidden = true;
      selecionarUF(s.id);
    } else if (s.tipo === 'geo') {
      inpBusca().value = s.rotulo; fecharSugs();
      definirRef(s.lng, s.lat, 'busca', s.rotulo);
      S.area = true;
      map.flyTo({ center: [s.lng, s.lat], zoom: 14.2, offset: offsetMapa(), speed: 1.3 });
      renderPainel();
    } else if (s.tipo === 'endereco' || s.tipo === 'cep') {
      desenharSugs('', `<div class="skel" style="height:48px;margin:6px 4px"></div>`);
      try {
        let q = s.q;
        if (s.tipo === 'cep') {
          const r = await fetch(cfg.geocodificacao.cep_url.replace('{cep}', s.cep));
          const j = await r.json();
          if (j.erro) { sugs = []; desenharSugs('', '<div class="sug-vazio">CEP não encontrado.</div>'); return; }
          q = [j.logradouro, j.bairro, j.localidade, j.uf].filter(Boolean).join(', ');
          let res = await geocodificar(q);
          if (!res.length) res = await geocodificar(`${j.localidade}, ${j.uf}`);
          if (res[0]) { res[0].rotulo = `CEP ${s.cep.slice(0, 5)}-${s.cep.slice(5)}`; res[0].sub = q; }
          sugs = res;
        } else sugs = await geocodificar(q);
        sugIdx = sugs.length ? 0 : -1;
        if (sugs.length === 1 || s.tipo === 'cep') return escolherSug(sugs[0]);
        desenharSugs('');
      } catch (err) {
        if (err.name === 'AbortError') return;
        sugs = []; desenharSugs('', '<div class="sug-vazio">Não foi possível consultar o endereço agora. Tente novamente.</div>');
      }
    }
  }

  /* ================= geolocalização ================= */
  function localizar() {
    const b = $('#geo');
    if (!('geolocation' in navigator)) return toast('Seu navegador não oferece localização.', 'i-info');
    b.classList.add('busy');
    navigator.geolocation.getCurrentPosition((pos) => {
      b.classList.remove('busy'); b.classList.add('ativo');
      const { latitude: lat, longitude: lng } = pos.coords;
      definirRef(lng, lat, 'voce', 'Você está aqui');
      S.area = true;
      map.flyTo({ center: [lng, lat], zoom: 14, offset: offsetMapa(), speed: 1.4 });
      renderPainel();
      toast('Mostrando as unidades mais perto de você', 'i-locate');
    }, (err) => {
      b.classList.remove('busy');
      toast(err.code === 1 ? 'Localização não autorizada. Use a busca por endereço ou CEP.' : 'Não foi possível obter sua localização.', 'i-info', 4200);
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  /* ================= modais ================= */
  let focoAntes = null;
  function abrirModal(sel) {
    focoAntes = document.activeElement;
    const m = $(sel); m.hidden = false;
    setTimeout(() => (m.querySelector('input:not([readonly]),select,button.btn,.ibtn') || m).focus(), 60);
  }
  function fecharModal(m) { m.hidden = true; focoAntes?.focus?.(); }

  function resumoSelecao() {
    const p = [];
    if (S.sel) p.push(ix.estab.get(S.sel)?.nome);
    if (S.modo === 'comparar' && S.cmp.length) p.push('Comparação: ' + S.cmp.map((x) => ix.produto.get(x).nome).join(' × '));
    else if (S.produtos.size) p.push('Planos: ' + [...S.produtos].map((x) => ix.produto.get(x).nome).join(', '));
    else if (S.operadoras.size) p.push('Operadoras: ' + [...S.operadoras].map(nomeOper).join(', '));
    if (S.redes.size < ORDEM_REDE.length) p.push([...S.redes].map((r) => REDES[r].nome).join(', '));
    if (S.categorias.size < D.categorias.length) p.push([...S.categorias].map((c) => ix.categoria.get(c).plural).join(', '));
    if (S.cidade) p.push(rotuloCidade(ix.cidade.get(S.cidade))); else if (S.uf) p.push(ix.estado.get(S.uf)?.nome);
    return p.filter(Boolean).join(' · ') || 'Rede credenciada no mapa';
  }

  function abrirShare(focoUnidade) {
    const link = linkAtual({ comVista: !focoUnidade });
    $('#shareResumo').textContent = resumoSelecao();
    $('#shareLink').value = link;
    $('#shareNativo').hidden = !navigator.share;
    abrirModal('#mShare');
  }

  function interesseAtual() {
    const ids = S.modo === 'comparar' && S.cmp.length ? S.cmp : [...S.produtos];
    return {
      produtos: ids.map((id) => ix.produto.get(id)).filter(Boolean).map((p) => ({ id: p.id, nome: p.nome, operadora_id: p.operadora_id, operadora: nomeOper(p.operadora_id) })),
      estabelecimento: S.sel ? (({ id, nome, cidade, uf }) => ({ id, nome, cidade, uf }))(ix.estab.get(S.sel)) : null
    };
  }
  /* ================= bottom sheet (celular) ================= */
  const sheet = { estado: 'mid' };
  function alturas() {
    const H = $('#painel').getBoundingClientRect().height || innerHeight - 128;
    return { min: 118, mid: Math.round(innerHeight * 0.44), max: H };
  }
  function alturaSheet() { return mobile() ? (sheet.px ?? alturas()[sheet.estado]) : 0; }
  function definirSheet(estado) {
    sheet.estado = estado; sheet.px = null;
    const h = alturas()[estado];
    $('#painel').dataset.sheet = estado;
    document.documentElement.style.setProperty('--sheet-h', h + 'px');
  }
  function ligarSheet() {
    const p = $('#painel'), alvo = [$('#sheetHandle'), $('.tabs')];
    let y0 = 0, h0 = 0, t0 = 0, ativo = false, moveu = false;
    const down = (ev) => {
      if (!mobile()) return;
      ativo = true; moveu = false; y0 = ev.clientY; t0 = performance.now();
      h0 = alturas()[sheet.estado]; p.classList.add('arrastando');
    };
    const move = (ev) => {
      if (!ativo) return;
      const dy = ev.clientY - y0;
      if (Math.abs(dy) > 4) moveu = true;
      const { min, max } = alturas();
      sheet.px = Math.max(min - 30, Math.min(max, h0 - dy));
      document.documentElement.style.setProperty('--sheet-h', sheet.px + 'px');
    };
    const up = (ev) => {
      if (!ativo) return;
      ativo = false; p.classList.remove('arrastando');
      if (!moveu) { if (ev.target?.closest?.('#sheetHandle')) definirSheet(sheet.estado === 'min' ? 'mid' : sheet.estado === 'mid' ? 'max' : 'min'); else definirSheet(sheet.estado); return; }
      const v = (ev.clientY - y0) / (performance.now() - t0);
      const a = alturas(), h = sheet.px;
      let est;
      if (v > 0.6) est = sheet.estado === 'max' ? 'mid' : 'min';
      else if (v < -0.6) est = sheet.estado === 'min' ? 'mid' : 'max';
      else est = Object.entries(a).sort((x, y) => Math.abs(x[1] - h) - Math.abs(y[1] - h))[0][0];
      definirSheet(est);
    };
    alvo.forEach((el) => el.addEventListener('pointerdown', down));
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('resize', debounce(() => { definirSheet(sheet.estado); renderLegenda(); }, 150));
    definirSheet('mid');
  }

  /* ================= eventos ================= */
  function ligarUI() {
    ligarSheet();
    $$('.tab').forEach((t) => t.addEventListener('click', (ev) => {
      if (mobile() && sheet.estado === 'min') definirSheet('mid');
      trocarModo(t.dataset.modo); ev.stopPropagation();
    }));

    const painel = $('#painel');
    painel.addEventListener('click', (ev) => {
      const it = ev.target.closest('.item');
      if (it) return abrirDetalhe(it.dataset.id);
      const a = ev.target.closest('[data-acao]');
      if (a) {
        const ac = a.dataset.acao;
        if (ac === 'voltar') fecharDetalhe();
        else if (ac === 'mais') { S.limite += 60; renderPainel(); }
        else if (ac === 'limpar') limparFiltros();
        else if (ac === 'enquadrar') { S.area = false; renderPainel(); enquadrar(); }
        else if (ac === 'semlocal') { S.area = false; renderPainel(); }
        else if (ac === 'share-u') abrirShare(true);
        else if (ac === 'pdf-u') pdfUnidade(S.sel);
        else if (ac === 'pdf-cidade') pdfCidade();
        else if (ac === 'proximos') verProximos(a.dataset.cat || '');
        else if (ac === 'sair-prox') sairProximos();
        else if (ac === 'abrir-filtros') abrirFiltros();
        return;
      }
      const rm = ev.target.closest('[data-rm]');
      if (rm) {
        const t = rm.dataset.rm, v = rm.dataset.v;
        if (t === 'uf') { S.uf = ''; S.cidade = ''; } else if (t === 'cidade') S.cidade = '';
        else if (t === 'op') S.operadoras.delete(v); else if (t === 'prod') S.produtos.delete(v);
        else if (t === 'rede') { S.redes.delete(v); if (!S.redes.size) S.redes = new Set(ORDEM_REDE); }
        else if (t === 'ref') { S.ref = null; mkRef?.remove(); mkRef = null; $('#geo').classList.remove('ativo'); }
        return mudou();
      }
      const c = ev.target.closest('[data-cmp]');
      if (c) {
        const id = c.dataset.cmp;
        if (S.cmp.includes(id)) S.cmp = S.cmp.filter((x) => x !== id);
        else if (S.cmp.length >= MAX_CMP) return toast(`Compare até ${MAX_CMP} planos por vez.`, 'i-info');
        else S.cmp.push(id);
        if (!S.cmp.includes(S.cmpFiltro)) S.cmpFiltro = 'todas';
        mudou();
        if (S.cmp.length >= 2 && map) setTimeout(() => { if (!S.filtrados.some((e) => localizavel(e) && map.getBounds().contains([e.lng, e.lat]))) enquadrar(); }, 50);
        return;
      }
      const sg = ev.target.closest('[data-seg]');
      if (sg) { S.cmpFiltro = sg.dataset.seg; mudou(); }
    });
    painel.addEventListener('change', (ev) => {
      if (ev.target.id === 'tgArea') { S.area = ev.target.checked; S.limite = 60; renderPainel(); }
      if (ev.target.id === 'selOrdem') { S.ordem = ev.target.value; renderPainel(); }
    });
    painel.addEventListener('input', debounce((ev) => { if (ev.target.id === 'cmpBusca') { S.cmpBusca = ev.target.value; renderComparar(); } }, 140));
    let hlAtual = null;
    painel.addEventListener('mouseover', (ev) => { const it = ev.target.closest('.item'); const id = it?.dataset.id || null; if (id !== hlAtual) { hlAtual = id; realcarPin(id, !!id); } });
    painel.addEventListener('mouseleave', () => { hlAtual = null; realcarPin(null, false); });

    $('#legenda').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-leg]');
      if (!b) return;
      const r = b.dataset.leg;
      if (S.redes.size === ORDEM_REDE.length) S.redes = new Set([r]);
      else if (S.redes.has(r)) { S.redes.delete(r); if (!S.redes.size) S.redes = new Set(ORDEM_REDE); }
      else S.redes.add(r);
      mudou();
    });

    const inp = inpBusca();
    inp.addEventListener('input', debounce(sugerir, 120));
    inp.addEventListener('focus', () => { if (inp.value.trim()) sugerir(); });
    inp.addEventListener('keydown', (ev) => {
      const box = $('#sugestoes');
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        if (box.hidden || !sugs.length) return;
        ev.preventDefault();
        sugIdx = (sugIdx + (ev.key === 'ArrowDown' ? 1 : -1) + sugs.length) % sugs.length;
        $$('.sug', box).forEach((b, i) => b.setAttribute('aria-selected', i === sugIdx));
        $('#sug' + sugIdx)?.scrollIntoView({ block: 'nearest' });
        inp.setAttribute('aria-activedescendant', 'sug' + sugIdx);
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        if (box.hidden) sugerir();
        escolherSug(sugs[sugIdx >= 0 ? sugIdx : 0]);
      } else if (ev.key === 'Escape') { fecharSugs(); inp.blur(); }
    });
    $('#sugestoes').addEventListener('click', (ev) => { const b = ev.target.closest('.sug'); if (b) escolherSug(sugs[+b.dataset.i]); });
    $('#buscaLimpar').addEventListener('click', () => { inp.value = ''; fecharSugs(); $('#buscaLimpar').hidden = true; inp.focus(); });
    document.addEventListener('pointerdown', (ev) => { if (!ev.target.closest('#search')) fecharSugs(); });

    $('#zIn').onclick = () => map.zoomIn();
    $('#zOut').onclick = () => map.zoomOut();
    $('#geo').onclick = localizar;
    $('#recentrar').onclick = () => {
      const c = S.cidade && ix.cidade.get(S.cidade);
      map.flyTo({ center: temCentro(c) ? c.centro : cfg.mapa.centro_inicial, zoom: temCentro(c) ? c.zoom || 12 : cfg.mapa.zoom_inicial, offset: offsetMapa() });
    };

    $('#btnShare').onclick = () => abrirShare(false);

    $$('.modal').forEach((m) => m.addEventListener('click', (ev) => { if (ev.target.closest('[data-fechar]')) fecharModal(m); }));
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const m = $$('.modal').find((x) => !x.hidden);
      if (m) return fecharModal(m);
      if (S.sel && document.activeElement !== inpBusca()) fecharDetalhe();
    });

    $('#filtrosBody').addEventListener('input', debounce(ev=>{if(ev.target.id==='fBuscaPlano'){S.filtroBusca=ev.target.value;renderFiltros();const el=$('#fBuscaPlano');el?.focus();}},140));
    $('#filtrosBody').addEventListener('change',ev=>{if(ev.target.id==='fContrato'){S.filtroContrato=ev.target.value;renderFiltros();}});
    $('#filtrosBody').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-f]');
      if (!b) return;
      const v = b.dataset.v, t = b.dataset.f;
      const set = t === 'cat' ? S.categorias : t === 'op' ? S.operadoras : t === 'rede' ? S.redes : S.produtos;
      if (set.has(v)) set.delete(v); else set.add(v);
      if (t === 'cat' && !S.categorias.size) D.categorias.forEach((c) => S.categorias.add(c.id));
      if (t === 'rede' && !S.redes.size) ORDEM_REDE.forEach((r) => S.redes.add(r));
      if (t === 'op') [...S.produtos].forEach((p) => { if (S.operadoras.size && !S.operadoras.has(ix.produto.get(p).operadora_id)) S.produtos.delete(p); });
      mudou();
    });
    $('#fLimpar').onclick = limparFiltros;
    $('#fAplicar').addEventListener('click', () => { if (map && S.filtrados.length && !S.filtrados.some((e) => localizavel(e) && map.getBounds().contains([e.lng, e.lat]))) setTimeout(enquadrar, 50); });

    $('#shareCopiar').onclick = async () => {
      const i = $('#shareLink');
      try { await navigator.clipboard.writeText(i.value); } catch (_) { i.select(); document.execCommand?.('copy'); }
      toast('Link copiado');
    };
    $('#shareNativo').onclick = async () => { try { await navigator.share({ title: 'França Maps', text: resumoSelecao(), url: $('#shareLink').value }); } catch (_) { /* cancelado */ } };

  }

  function limparFiltros() {
    S.operadoras.clear(); S.produtos.clear(); S.proximos = null; S.filtroBusca=''; S.filtroContrato='';
    S.redes = new Set(ORDEM_REDE);
    D.categorias.forEach((c) => S.categorias.add(c.id));
    mudou();
  }

  // API pública mínima para integrações (ex.: Cotador França incorporando o mapa)
  window.FrancaMaps = {
    mapa: () => map,
    selecao: () => ({ ...interesseAtual(), uf: S.uf, cidade_id: S.cidade, categorias: [...S.categorias], redes: [...S.redes], link: linkAtual({ comVista: false }) }),
    abrirUnidade: (id) => abrirDetalhe(id),
    compararProdutos: (ids) => { S.cmp = ids.filter((x) => ix.produto.has(x)).slice(0, MAX_CMP); trocarModo('comparar'); mudou(); },
    filtrar: (f = {}) => { if ('uf' in f) S.uf = f.uf || ''; if ('cidade' in f) S.cidade = f.cidade || ''; if (f.produtos) S.produtos = new Set(f.produtos); if (f.operadoras) S.operadoras = new Set(f.operadoras); if (f.redes) S.redes = new Set(f.redes.filter((r) => REDES[r])); mudou(); }
  };
  addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || d.tipo !== 'francamaps:comando' || !window.FrancaMaps[d.acao]) return;
    try { window.FrancaMaps[d.acao](...(d.args || [])); } catch (_) { /* ignora */ }
  });

  iniciar();
})();
