/* França Maps — painel: geocodificação dos registros pendentes
 *
 * Regras:
 *  - Só trabalha com registros visíveis no catálogo que ainda não aparecem no mapa.
 *  - Usa o endereço cadastrado na base; nunca o centro do município.
 *  - Nada é gravado sem aprovação explícita (individual ou "confiança alta").
 *  - Respeita a política do Nominatim: no máximo uma consulta por segundo.
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const A = () => window.FMAdmin;
  const sem = (s) => FMData.semAcento(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const ROTULO = {
    sem_correspondencia_segura: 'Sem correspondência segura',
    endereco_cnes_sem_coordenada_plausivel: 'Endereço do CNES sem coordenada plausível',
    coordenada_fora_municipio: 'Coordenada cadastral fora do município',
    sem_coordenadas: 'Sem coordenadas',
    '': 'Sem situação informada'
  };

  let cfg = null, rodando = false, pausar = false;
  const resultados = new Map();   // id -> { e, cand, conf, motivo }

  const log = () => { const W = A().W; W.geocodificacao = W.geocodificacao || {}; return W.geocodificacao; };
  const porId = () => new Map(A().W.estabelecimentos.map((e) => [e.id, e]));
  const cidades = () => new Map((A().W.localidades?.cidades || []).map((c) => [String(c.id), c]));
  const temEndereco = (e) => !!(String(e.endereco_original || '').trim() || String(e.logradouro || '').trim());

  function pendentes() {
    const cs = cidades();
    const lim = FMData.limitesCoord(A().W.estabelecimentos.map((x) => ({ visivel_catalogo: x.visivel_catalogo, status_localizacao: x.status_localizacao, cidade_id: x.cidade_id, lat: Number(x.lat), lng: Number(x.lng) })), cs);
    return A().W.estabelecimentos.filter((e) => {
      if (e.visivel_catalogo === false || e.status_localizacao === 'candidata_cnes') return false;
      const n = FMData.normEstab(e);
      if (!FMData.localizavel(n)) return true;
      const km = FMData.coordSuspeita(n, cs.get(String(e.cidade_id)), lim.get(e.cidade_id));
      if (km) e._situacaoGeo = `coordenada_fora_municipio`;
      return !!km;
    });
  }
  function fila() {
    const uf = $('#gcUF').value, st = $('#gcStatus').value, soEnd = $('#gcSoEnd').checked, pular = $('#gcPular').checked;
    const L = log();
    return pendentes().filter((e) => (!uf || e.uf === uf) && (!st || (e._situacaoGeo || e.status_localizacao || '') === st) && (!soEnd || temEndereco(e)) && (!pular || !L[e.id]));
  }

  function render() {
    if (!A()?.W) return;
    const p = pendentes();
    const comEnd = p.filter(temEndereco).length;
    const L = log();
    const aprov = Object.values(L).filter((x) => x.status === 'aprovado').length;
    $('#gcKpis').innerHTML = [['Pendentes visíveis sem mapa', p.length, 'dest'], ['Com endereço', comEnd], ['Sem endereço (não geocodificáveis)', p.length - comEnd], ['Aprovados nesta base', aprov]]
      .map(([n, x, c]) => `<div class="kpi ${c || ''}"><b>${A().fmt(x)}</b><span>${n}</span></div>`).join('');
    const ufs = [...new Set(p.map((e) => e.uf))].sort();
    const sts = [...new Set(p.map((e) => e._situacaoGeo || e.status_localizacao || ''))];
    const selUF = $('#gcUF'), selSt = $('#gcStatus');
    const vUF = selUF.value, vSt = selSt.value;
    selUF.innerHTML = '<option value="">Todos</option>' + ufs.map((u) => `<option>${A().esc(u)}</option>`).join('');
    selSt.innerHTML = '<option value="">Todas as pendências</option>' + sts.map((s) => `<option value="${A().esc(s)}">${A().esc(ROTULO[s] || s)}</option>`).join('');
    selUF.value = vUF; selSt.value = vSt;
    atualizarFila();
    renderTabela();
  }
  function atualizarFila() {
    const n = fila().length;
    $('#gcFila').textContent = `${A().fmt(n)} registro(s) na fila · cerca de ${Math.ceil(n * 1.3 / 60)} min de busca.`;
  }

  /* ---------- consulta ---------- */
  async function consultar(params) {
    const g = cfg.geocodificacao;
    const u = new URL(g.url);
    Object.entries({ format: 'jsonv2', addressdetails: '1', limit: '3', countrycodes: g.pais || 'br', 'accept-language': 'pt-BR', ...params })
      .forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
    if (g.email_contato) u.searchParams.set('email', g.email_contato);
    const r = await fetch(u, { headers: { Accept: 'application/json' } });
    if (r.status === 429) throw Object.assign(new Error('limite'), { limite: true });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  function distKm(a, b) {
    const R = 6371, k = Math.PI / 180;
    const dLa = (b[1] - a[1]) * k, dLo = (b[0] - a[0]) * k;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function avaliar(e, r) {
    const ad = r.address || {};
    const ufRes = String(ad['ISO3166-2-lvl4'] || '').replace('BR-', '');
    const munRes = [ad.city, ad.town, ad.village, ad.municipality, ad.city_district].filter(Boolean).map(sem);
    const ufOK = !ufRes || ufRes === e.uf;
    const munOK = munRes.includes(sem(e.cidade));
    const numero = !!ad.house_number || ['building', 'amenity', 'healthcare', 'office'].includes(r.category || r.class);
    const c = cidades().get(String(e.cidade_id));
    const d = Array.isArray(c?.centro) ? distKm(c.centro, [+r.lon, +r.lat]) : null;
    let conf = 'baixa';
    if (ufOK && munOK && numero && (d == null || d < 15)) conf = 'alta';
    else if (ufOK && munOK && (d == null || d < 40)) conf = 'media';
    const motivo = [ufOK ? null : `UF ${ufRes || '?'} diferente`, munOK ? null : 'município divergente', numero ? null : 'sem número exato', d != null ? `${d.toFixed(1).replace('.', ',')} km do centro de referência` : null].filter(Boolean).join(' · ');
    return { conf, motivo, d };
  }

  async function geocodificarUm(e) {
    const tentativas = [];
    const rua = [e.logradouro, e.numero].filter(Boolean).join(', ');
    if (rua && e.cidade) tentativas.push({ street: `${e.numero ? e.numero + ' ' : ''}${e.logradouro}`, city: e.cidade, state: e.uf, postalcode: (e.cep || '').replace(/\D/g, ''), country: 'Brasil' });
    if (e.endereco_original) tentativas.push({ q: e.endereco_original.replace(/\s+[–-]\s+/g, ', ') + ', Brasil' });
    for (const t of tentativas) {
      const res = await consultar(t);
      await dormir(1100);
      if (res.length) {
        const av = res.map((r) => ({ r, ...avaliar(e, r) }));
        const ordem = { alta: 0, media: 1, baixa: 2 };
        av.sort((a, b) => ordem[a.conf] - ordem[b.conf] || (a.d ?? 99) - (b.d ?? 99));
        return av[0];
      }
    }
    return null;
  }

  async function iniciar() {
    if (rodando) return;
    const q = fila();
    if (!q.length) return A().toast('Nenhum registro na fila com esses filtros.');
    rodando = true; pausar = false;
    $('#gcIniciar').disabled = true; $('#gcPausar').disabled = false;
    let feitos = 0, achados = 0, falhas = 0;
    for (const e of q) {
      if (pausar) break;
      $('#gcStatusTxt').textContent = `Consultando ${feitos + 1} de ${q.length}: ${e.nome}`;
      try {
        const m = await geocodificarUm(e);
        if (m) {
          achados++;
          resultados.set(e.id, { e, cand: m.r, conf: m.conf, motivo: m.motivo });
        } else {
          resultados.set(e.id, { e, cand: null, conf: 'nada', motivo: 'Nenhum resultado para o endereço' });
          log()[e.id] = { status: 'sem_resultado', data: hoje() };
        }
      } catch (err) {
        falhas++;
        if (err.limite) { $('#gcStatusTxt').textContent = 'O serviço pediu uma pausa (limite de consultas). Aguardando 60 segundos…'; await dormir(60000); }
        else if (falhas >= 5 && !achados) { $('#gcStatusTxt').textContent = 'Não foi possível acessar o serviço de endereços. Verifique a conexão e tente de novo.'; break; }
      }
      feitos++;
      $('#gcBarra').style.width = (feitos / q.length * 100) + '%';
      if (feitos % 5 === 0 || feitos === q.length) renderTabela();
    }
    rodando = false;
    $('#gcIniciar').disabled = false; $('#gcPausar').disabled = true;
    if (!$('#gcStatusTxt').textContent.startsWith('Não foi')) $('#gcStatusTxt').textContent = `${pausar ? 'Pausado' : 'Concluído'}: ${feitos} consultados, ${achados} com resultado, ${feitos - achados - falhas} sem resultado${falhas ? `, ${falhas} com erro` : ''}.`;
    await A().salvar();
    renderTabela(); atualizarFila();
  }

  /* ---------- aprovação ---------- */
  function aplicar(id, lat, lng, extra) {
    const e = porId().get(id);
    if (!e) return false;
    Object.assign(e, {
      lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6,
      status_localizacao: extra.status, verificacao_geografica: "revisada_painel", metodo_localizacao: extra.metodo, fonte_localizacao: extra.fonte,
      data_localizacao: hoje(), precisao_localizacao: extra.precisao || '',
      nota_localizacao: extra.nota
    });
    log()[id] = { status: 'aprovado', data: hoje(), lat: e.lat, lng: e.lng, metodo: extra.metodo, fonte: extra.fonte, confianca: extra.precisao || '' };
    return true;
  }
  function aprovar(id) {
    const r = resultados.get(id);
    if (!r?.cand) return;
    aplicar(id, +r.cand.lat, +r.cand.lon, {
      status: 'geocodificada_revisada', metodo: 'nominatim_revisado_no_painel',
      fonte: `OpenStreetMap Nominatim: ${r.cand.display_name}`, precisao: `confianca_${r.conf}`,
      nota: 'Coordenada obtida pela geocodificação do endereço cadastrado e aprovada no painel. Posição aproximada.'
    });
    r.estado = 'aprovado';
  }
  function rejeitar(id) {
    const r = resultados.get(id);
    log()[id] = { status: 'rejeitado', data: hoje(), candidato: r?.cand?.display_name || '' };
    if (r) r.estado = 'rejeitado';
  }

  function renderTabela() {
    const box = $('#gcTabela');
    const lst = [...resultados.values()].reverse();
    $('#gcAprovarAlta').disabled = !lst.some((r) => r.conf === 'alta' && !r.estado);
    if (!lst.length) { box.innerHTML = '<div class="val warn"><b>Nenhum resultado ainda.</b> Inicie a busca para revisar os candidatos aqui.</div>'; return; }
    const esc = A().esc;
    const ordem = { alta: 0, media: 1, baixa: 2, nada: 3 };
    lst.sort((a, b) => (a.estado ? 1 : 0) - (b.estado ? 1 : 0) || ordem[a.conf] - ordem[b.conf]);
    box.innerHTML = `<table><thead><tr><th>Estabelecimento</th><th>Endereço na base</th><th>Resultado encontrado</th><th>Confiança</th><th></th></tr></thead><tbody>
      ${lst.slice(0, 400).map(({ e, cand, conf, motivo, estado }) => `<tr class="${estado || ''}" data-id="${esc(e.id)}">
        <td><b>${esc(e.nome)}</b><br><small class="muted">${esc(e.id)}</small></td>
        <td>${esc(e.endereco_original || [e.logradouro, e.numero, e.bairro].filter(Boolean).join(', '))}<br><small class="muted">${esc(e.cidade)} – ${esc(e.uf)}</small></td>
        <td>${cand ? `${esc(cand.display_name)}<br><a class="small" href="https://www.openstreetmap.org/?mlat=${cand.lat}&mlon=${cand.lon}#map=18/${cand.lat}/${cand.lon}" target="_blank" rel="noopener">Conferir no mapa</a>` : '<span class="muted">—</span>'}</td>
        <td><span class="conf ${conf}">${{ alta: 'Alta', media: 'Média', baixa: 'Baixa', nada: 'Sem resultado' }[conf]}</span><br><small class="muted">${esc(motivo)}</small></td>
        <td>${estado ? `<b class="small">${estado === 'aprovado' ? 'Aprovado' : 'Rejeitado'}</b>` : `<div class="gc-acoes">${cand ? '<button class="ok" data-gc="aprovar">Aprovar</button><button data-gc="rejeitar">Rejeitar</button>' : ''}<button data-gc="manual">Informar</button></div>
          <div class="gc-man" hidden><input placeholder="lat, lng (ex.: -16.6869, -49.2648)" data-gc-ll><input placeholder="Fonte da coordenada (obrigatória)" data-gc-fonte><button class="btn dark sm" data-gc="salvar-manual">Salvar</button></div>`}</td></tr>`).join('')}
      </tbody></table>${lst.length > 400 ? '<div class="rodape-t">Mostrando os 400 primeiros.</div>' : ''}`;
  }

  function csv() {
    const L = log(), m = porId();
    const linhas = Object.entries(L).map(([id, x]) => ({ id, nome: m.get(id)?.nome || '', uf: m.get(id)?.uf || '', cidade: m.get(id)?.cidade || '', endereco: m.get(id)?.endereco_original || '', ...x }));
    A().baixar(`geocodificacao-${hoje()}.csv`, FMData.toCSV(linhas, ['id', 'nome', 'uf', 'cidade', 'endereco', 'status', 'data', 'lat', 'lng', 'metodo', 'confianca', 'fonte', 'candidato']), 'text/csv');
  }

  function ligar() {
    $('#gcIniciar').onclick = iniciar;
    $('#gcPausar').onclick = () => { pausar = true; $('#gcStatusTxt').textContent = 'Pausando após a consulta atual…'; };
    ['#gcUF', '#gcStatus', '#gcSoEnd', '#gcPular'].forEach((s) => $(s).addEventListener('change', atualizarFila));
    $('#gcLog').onclick = csv;
    $('#gcAprovarAlta').onclick = async () => {
      let n = 0;
      for (const [id, r] of resultados) if (r.conf === 'alta' && !r.estado) { aprovar(id); n++; }
      await A().salvar(); renderTabela(); render();
      A().toast(`${n} coordenada(s) aprovada(s) no rascunho.`);
    };
    $('#gcTabela').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-gc]');
      if (!b) return;
      const tr = b.closest('tr'), id = tr.dataset.id, ac = b.dataset.gc;
      if (ac === 'aprovar') { aprovar(id); await A().salvar(); render(); A().toast('Coordenada aprovada no rascunho.'); }
      else if (ac === 'rejeitar') { rejeitar(id); await A().salvar(); renderTabela(); }
      else if (ac === 'manual') { tr.querySelector('.gc-man').hidden = false; tr.querySelector('[data-gc-ll]').focus(); }
      else if (ac === 'salvar-manual') {
        const [lat, lng] = tr.querySelector('[data-gc-ll]').value.split(/[,;\s]+/).filter(Boolean).map((x) => Number(x.replace(',', '.')));
        const fonte = tr.querySelector('[data-gc-fonte]').value.trim();
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -34.5 || lat > 6 || lng < -74.5 || lng > -28.5) return A().toast('Coordenada inválida ou fora do Brasil.', 'err');
        if (fonte.length < 5) return A().toast('Informe a fonte da coordenada.', 'err');
        aplicar(id, lat, lng, { status: 'coordenada_manual_revisada', metodo: 'informada_manualmente_no_painel', fonte, nota: 'Coordenada informada manualmente no painel, com fonte registrada.' });
        const r = resultados.get(id); if (r) r.estado = 'aprovado';
        await A().salvar(); render(); A().toast('Coordenada salva no rascunho.');
      }
    });
  }

  window.addEventListener('fmadmin:pronto', async () => {
    try { cfg = await FMData.getJSON('data/config.json'); } catch (_) { cfg = null; }
    if (A().W.config) cfg = A().W.config;
    ligar();
  });
  window.addEventListener('fmadmin:secao', (ev) => { if (ev.detail === 'geocod') render(); });
})();
