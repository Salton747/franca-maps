/* França Maps — painel administrativo (sem servidor)
 * Fluxo: importar CSV/JSON → rascunho de trabalho (salvo neste navegador)
 *        → pré-visualizar na plataforma (rascunho ativo) → baixar pacote data/ e publicar no servidor.
 */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString('pt-BR');
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const UFS = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins' };

  let W = null;          // pacote de trabalho
  let oficial = null;    // base publicada (para recomeçar)
  let manifesto = null;
  let pendente = null;   // importação em pré-visualização
  let desfazer = null;
  let entTabela = 'operadoras';
  let metadados = null;

  function toast(msg, tipo = '', acao) {
    const t = document.createElement('div');
    t.className = 'toast ' + tipo;
    t.textContent = msg;
    if (acao) { const b = document.createElement('button'); b.className = 'lnk'; b.style.color = '#FFB27A'; b.style.marginLeft = '10px'; b.textContent = acao.rotulo; b.onclick = () => { acao.fn(); t.remove(); }; t.append(b); }
    $('#toasts').append(t);
    setTimeout(() => t.remove(), acao ? 7000 : 3500);
  }
  function baixar(nome, conteudo, tipo = 'application/json') {
    const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo + ';charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function sha256(txt) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  const limpar = (arr) => arr.map(({ _busca, ...r }) => r);

  /* ---------- carga ---------- */
  async function iniciar() {
    const r = await FMData.carregar({ ignorarRascunho: true, completo: true });
    try { metadados = await FMData.getJSON('data/metadados.json'); } catch (_) { metadados = null; }
    manifesto = r.manifesto;
    oficial = { ...clone({ ...r.pacote, operadoras: r.pacote.operadoras, produtos: r.pacote.produtos, estabelecimentos: limpar(r.pacote.estabelecimentos), coberturas: r.pacote.coberturas }), config: r.config };
    const hash = r.config.admin?.senha_sha256;
    if (hash) await portao(hash);
    const trab = await FMData.lerRascunho('trabalho');
    if (trab) { W = trab; W._origem = `Rascunho de trabalho salvo em ${new Date(trab._salvo_em).toLocaleString('pt-BR')}`; }
    else { W = clone(oficial); W._origem = 'Base publicada no servidor'; }
    W.config = W.config || clone(oficial.config);
    ligar();
    renderGeral();
  }

  function portao(hash) {
    return new Promise((res) => {
      $('#gate').hidden = false;
      $('#gateSenha').focus();
      $('#gateForm').onsubmit = async (ev) => {
        ev.preventDefault();
        if (await sha256($('#gateSenha').value) === hash) { $('#gate').hidden = true; res(); }
        else { $('#gateErro').hidden = false; $('#gateSenha').select(); }
      };
    });
  }

  async function salvarTrabalho() {
    try { await FMData.salvarRascunho(W, 'trabalho'); W._origem = 'Rascunho de trabalho (salvo neste navegador)'; } catch (_) { toast('Não foi possível salvar o rascunho neste navegador.', 'err'); }
  }

  const normalizado = () => FMData.normalizarPacote(clone(W));

  /* ---------- visão geral ---------- */
  function renderGeral() {
    const p = normalizado();
    const v = FMData.validar(p);
    $('#geralSub').textContent = W._origem;
    const cid = new Set(p.estabelecimentos.map((e) => e.cidade_id).filter(Boolean)).size;
    const k = [['Estabelecimentos', p.estabelecimentos.length, 'dest'], ['Operadoras', p.operadoras.length], ['Produtos', p.produtos.length], ['Coberturas', p.coberturas.length], ['Cidades com rede', cid]];
    $('#kpis').innerHTML = k.map(([n, x, c]) => `<div class="kpi ${c || ''}"><b>${fmt(x)}</b><span>${n}</span></div>`).join('');
    $('#validacao').innerHTML = valHTML(v, p);
  }
  function valHTML(v, p) {
    if (!p.estabelecimentos.length && !p.operadoras.length) return `<div class="val warn"><b>Base vazia.</b> Importe a base oficial para publicar a rede.</div>`;
    let h = '';
    if (!v.erros.length && !v.avisos.length) h += `<div class="val ok"><b>Tudo certo.</b> Nenhum problema encontrado.</div>`;
    if (v.erros.length) h += `<div class="val err"><b>${fmt(v.erros.length)} erro(s)</b> precisam ser corrigidos antes de publicar.</div>`;
    if (v.avisos.length) h += `<div class="val warn"><b>${fmt(v.avisos.length)} aviso(s)</b> para revisar.</div>`;
    const itens = [...v.erros.map((x) => ['e', x]), ...v.avisos.map((x) => ['w', x])].slice(0, 200);
    if (itens.length) h += `<div class="val-lista">${itens.map(([t, x]) => `<div class="${t}">${esc(x.entidade)}${x.linha ? ` · linha ${x.linha}` : ''}${x.id ? ` · ${esc(x.id)}` : ''} — ${esc(x.msg)}</div>`).join('')}</div>`;
    return h;
  }

  /* ---------- navegação ---------- */
  function ir(sec) {
    $$('.sec').forEach((s) => s.hidden = s.id !== 'sec-' + sec);
    $$('#nav button').forEach((b) => { if (b.dataset.sec === sec) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (sec === 'geral') renderGeral();
    if (sec === 'dados') renderTabela();
    if (sec === 'publicar') renderPublicar();
    if (sec === 'config') preencherConfig();
    window.dispatchEvent(new CustomEvent('fmadmin:secao', { detail: sec }));
    scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- importação ---------- */
  const valorRadio = (n) => $(`input[name=${n}]:checked`).value;

  function cidadeDe(r) {
    if (r.centro === null || r.id_provisorio) return {id:String(r.id),nome:r.nome,uf:String(r.uf).toUpperCase(),centro:null,zoom:12,id_provisorio:true};
    if (r.centro) return { id: String(r.id), nome: r.nome, uf: String(r.uf).toUpperCase(), centro: r.centro, zoom: Number(r.zoom) || 12 };
    const lat = Number(String(r.lat).replace(',', '.')), lng = Number(String(r.lng).replace(',', '.'));
    return { id: String(r.id || r.codigo_ibge), nome: r.nome, uf: String(r.uf).toUpperCase(), centro: [lng, lat], zoom: Number(r.zoom) || 12 };
  }

  function aplicar(base, ent, linhas, modo) {
    const p = clone(base);
    const st = { novos: 0, atualizados: 0, removidos: 0 };
    if (ent === 'cidades') {
      const cs = linhas.map(cidadeDe);
      const atual = modo === 'substituir' ? [] : p.localidades.cidades || [];
      if (modo === 'substituir') st.removidos = (p.localidades.cidades || []).length;
      const m = new Map(atual.map((c) => [c.id, c]));
      cs.forEach((c) => { if (m.has(c.id)) st.atualizados++; else st.novos++; m.set(c.id, c); });
      p.localidades.cidades = [...m.values()];
      const ufs = new Set(p.localidades.cidades.map((c) => c.uf));
      p.localidades.estados = p.localidades.estados || [];
      ufs.forEach((uf) => {
        if (p.localidades.estados.some((e) => e.uf === uf)) return;
        const cc = p.localidades.cidades.filter((c) => c.uf === uf && Array.isArray(c.centro));
        const centro = cc.length ? [cc.reduce((a, c) => a + c.centro[0], 0) / cc.length, cc.reduce((a, c) => a + c.centro[1], 0) / cc.length] : null;
        p.localidades.estados.push({ uf, nome: UFS[uf] || uf, centro, zoom: 7 });
      });
      return { p, st };
    }
    const norm = linhas.map(FMData.normalizar[ent]);
    const chave = ent === 'coberturas' ? (c) => c.produto_id + '|' + c.estabelecimento_id : (r) => r.id;
    let atual = p[ent] || [];
    if (modo === 'substituir') { st.removidos = atual.length; atual = []; }
    if (modo === 'por_produto' && ent === 'coberturas') {
      const prods = new Set(norm.map((c) => c.produto_id));
      const antes = atual.length;
      atual = atual.filter((c) => !prods.has(c.produto_id));
      st.removidos = antes - atual.length;
    }
    const m = new Map(atual.map((r) => [chave(r), r]));
    norm.forEach((r) => { const k = chave(r); if (m.has(k)) st.atualizados++; else st.novos++; m.set(k, r); });
    p[ent] = [...m.values()];
    return { p, st };
  }

  async function lerArquivo(arq) {
    const ent = valorRadio('ent'), modo = valorRadio('modo');
    const txt = await arq.text();
    let dados;
    const ehJSON = /\.json$/i.test(arq.name) || /^\s*[[{]/.test(txt);
    try { dados = ehJSON ? JSON.parse(txt) : FMData.parseCSV(txt); } catch (e) { return mostrarPrevia(null, `Não foi possível ler o arquivo: ${e.message}`); }

    let p = clone(W), st = { novos: 0, atualizados: 0, removidos: 0 }, resumo = [];
    const blocos = [];
    if (ent === 'pacote') {
      if (Array.isArray(dados) || typeof dados !== 'object') return mostrarPrevia(null, 'O pacote completo deve ser um objeto JSON com as chaves operadoras, produtos, estabelecimentos e coberturas.');
      ['operadoras', 'produtos', 'estabelecimentos', 'coberturas'].forEach((k) => { if (Array.isArray(dados[k])) blocos.push([k, dados[k]]); });
      if (dados.localidades?.cidades) blocos.push(['cidades', dados.localidades.cidades]);
      if (Array.isArray(dados.categorias)) p.categorias = dados.categorias;
      if (Array.isArray(dados.localidades?.estados)) p.localidades.estados = dados.localidades.estados;
      if (!blocos.length) return mostrarPrevia(null, 'Nenhuma entidade reconhecida no pacote.');
    } else {
      const arr = Array.isArray(dados) ? dados : dados[ent] || (ent === 'cidades' && dados.cidades) || null;
      if (!arr) return mostrarPrevia(null, `O arquivo não contém uma lista de ${ent}.`);
      blocos.push([ent, arr]);
    }
    for (const [k, arr] of blocos) {
      const r = aplicar(p, k, arr, modo === 'por_produto' && k !== 'coberturas' ? 'mesclar' : modo);
      p = r.p;
      st.novos += r.st.novos; st.atualizados += r.st.atualizados; st.removidos += r.st.removidos;
      resumo.push(`${fmt(arr.length)} ${k}`);
    }
    pendente = { p, st, arquivo: arq.name, resumo };
    mostrarPrevia(pendente);
  }

  function mostrarPrevia(pd, erro) {
    const box = $('#previa');
    if (!pd) { box.innerHTML = `<div class="val err"><b>Erro.</b> ${esc(erro)}</div>`; return; }
    const v = FMData.validar(FMData.normalizarPacote(clone(pd.p)));
    box.innerHTML = `<h2 style="margin-top:6px">Pré-visualização · ${esc(pd.arquivo)}</h2>
      <div class="pv-head"><span class="tag">${esc(pd.resumo.join(' · '))}</span><span class="tag novo">+${fmt(pd.st.novos)} novos</span><span class="tag atu">${fmt(pd.st.atualizados)} atualizados</span>${pd.st.removidos ? `<span class="tag rem">−${fmt(pd.st.removidos)} removidos</span>` : ''}</div>
      ${valHTML(v, FMData.normalizarPacote(clone(pd.p)))}
      <div class="row"><button class="btn primary" id="aplicarImp" ${v.erros.length ? 'disabled' : ''}>Aplicar ao rascunho</button>
      ${v.erros.length ? '<button class="btn ghost" id="aplicarForca">Aplicar mesmo assim</button>' : ''}<button class="btn ghost" id="cancelarImp">Cancelar</button></div>`;
    const ok = async () => {
      const origem = W._origem;
      W = { ...pendente.p, config: W.config, _origem: origem };
      pendente = null;
      await salvarTrabalho();
      box.innerHTML = `<div class="val ok"><b>Importação aplicada ao rascunho.</b> Revise em Dados ou publique em Publicar.</div>`;
      toast('Importação aplicada ao rascunho');
    };
    $('#aplicarImp').onclick = ok;
    if ($('#aplicarForca')) $('#aplicarForca').onclick = ok;
    $('#cancelarImp').onclick = () => { pendente = null; box.innerHTML = ''; $('#arquivo').value = ''; };
  }

  /* ---------- tabela ---------- */
  const COLS = {
    operadoras: ['id', 'nome', 'nome_fantasia', 'registro_ans', 'ativo'],
    produtos: ['id', 'operadora_id', 'nome', 'segmentacao', 'acomodacao', 'abrangencia', 'ativo'],
    estabelecimentos: ['id', 'nome', 'categoria', 'bairro', 'cidade', 'uf', 'lat', 'lng'],
    coberturas: ['produto_id', 'estabelecimento_id', 'tipos'],
    cidades: ['id', 'nome', 'uf', 'centro', 'zoom']
  };
  function linhasDe(ent) { return ent === 'cidades' ? (W.localidades.cidades || []) : (W[ent] || []); }
  function renderTabela() {
    $$('#dadosTabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.ent === entTabela));
    const q = FMData.semAcento($('#dadosBusca').value.trim());
    const todas = linhasDe(entTabela);
    const lst = q ? todas.filter((r) => FMData.semAcento(Object.values(r).join(' ')).includes(q)) : todas;
    const cols = COLS[entTabela];
    const cel = (v) => Array.isArray(v) ? v.map((x) => typeof x === 'number' ? x.toFixed(4) : x).join(entTabela === 'cidades' ? ', ' : ' | ') : v === true ? 'sim' : v === false ? 'não' : v;
    $('#tabela').innerHTML = todas.length ? `<table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}<th></th></tr></thead><tbody>
      ${lst.slice(0, 300).map((r) => `<tr>${cols.map((c) => `<td class="${/lat|lng|zoom|ativo/.test(c) ? 'n' : ''}">${esc(cel(r[c]))}</td>`).join('')}<td><button class="del" data-del="${esc(entTabela === 'coberturas' ? r.produto_id + '|' + r.estabelecimento_id : r.id)}">Remover</button></td></tr>`).join('')}</tbody></table>
      <div class="rodape-t">${fmt(lst.length)} de ${fmt(todas.length)} registro(s)${lst.length > 300 ? ' · mostrando os 300 primeiros' : ''}</div>`
      : `<div class="val warn"><b>Nenhum registro.</b> Importe esta entidade na seção Importar.</div>`;
  }
  async function remover(chave) {
    desfazer = clone(W);
    let extra = '';
    if (entTabela === 'coberturas') { const [p, e] = chave.split('|'); W.coberturas = W.coberturas.filter((c) => !(c.produto_id === p && c.estabelecimento_id === e)); }
    else if (entTabela === 'cidades') W.localidades.cidades = W.localidades.cidades.filter((c) => c.id !== chave);
    else {
      W[entTabela] = W[entTabela].filter((r) => r.id !== chave);
      if (entTabela === 'estabelecimentos') { const n = W.coberturas.length; W.coberturas = W.coberturas.filter((c) => c.estabelecimento_id !== chave); extra = ` e ${n - W.coberturas.length} cobertura(s)`; }
      if (entTabela === 'produtos') { const n = W.coberturas.length; W.coberturas = W.coberturas.filter((c) => c.produto_id !== chave); extra = ` e ${n - W.coberturas.length} cobertura(s)`; }
      if (entTabela === 'operadoras') {
        const ps = new Set(W.produtos.filter((p) => p.operadora_id === chave).map((p) => p.id));
        W.produtos = W.produtos.filter((p) => !ps.has(p.id));
        W.coberturas = W.coberturas.filter((c) => !ps.has(c.produto_id));
        extra = ` com ${ps.size} produto(s)`;
      }
    }
    await salvarTrabalho();
    renderTabela();
    toast(`Registro removido${extra}`, '', { rotulo: 'Desfazer', fn: async () => { W = desfazer; await salvarTrabalho(); renderTabela(); } });
  }

  /* ---------- publicação ---------- */
  async function renderPublicar() {
    const v = FMData.validar(normalizado());
    $('#pubAlerta').innerHTML = v.erros.length ? `<div class="val err" style="margin-bottom:16px"><b>${fmt(v.erros.length)} erro(s)</b> na base. Corrija antes da publicação oficial (veja Visão geral).</div>` : '';
    const at = await FMData.lerRascunho('pacote');
    $('#pubLocalInfo').textContent = at ? `Rascunho ativo desde ${new Date(at._salvo_em).toLocaleString('pt-BR')}.` : 'Nenhum rascunho ativo neste navegador.';
    $('#pubVersao').value ||= new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  }
  /* Remove campos derivados e vazios para manter os arquivos publicados enxutos. */
  const ESSENCIAIS = new Set(['id', 'nome', 'categoria', 'uf', 'lat', 'lng', 'cidade_id', 'cidade', 'visivel_catalogo', 'status_validacao', 'status_localizacao']);
  function enxugar(e) {
    const o = {};
    for (const [k, v] of Object.entries(e)) {
      if (k.startsWith('_') || k === 'rede' || k === 'ans') continue;
      if (!ESSENCIAIS.has(k) && (v === '' || v == null || v === false || (Array.isArray(v) && !v.length))) continue;
      o[k] = v;
    }
    return o;
  }
  function pacoteExport() {
    const p = normalizado();
    const strip = (arr) => arr.map(enxugar);
    return { categorias: W.categorias, localidades: W.localidades, operadoras: p.operadoras, produtos: p.produtos, estabelecimentos: strip(p.estabelecimentos), coberturas: p.coberturas };
  }
  async function gerarZip() {
    if (typeof JSZip === 'undefined') return toast('Biblioteca de compactação indisponível.', 'err');
    const p = pacoteExport();
    const zip = new JSZip();
    const d = zip.folder('data');
    const porUF = new Map();
    const ufDe = new Map();
    p.estabelecimentos.forEach((e) => { const uf = e.uf || 'BR'; ufDe.set(e.id, uf); if (!porUF.has(uf)) porUF.set(uf, { est: [], cob: [] }); porUF.get(uf).est.push(e); });
    p.coberturas.forEach((c) => { const uf = ufDe.get(c.estabelecimento_id); if (uf) porUF.get(uf).cob.push(c); });
    if (!porUF.size) porUF.set('GO', { est: [], cob: [] });
    const versao = $('#pubVersao').value.trim() || new Date().toISOString().slice(0, 10);
    const man = {
      versao_dados: versao, atualizado_em: new Date().toISOString(), fonte: manifesto?.fonte || 'Base da Corretora e Assessoria França', status: p.estabelecimentos.some(e => e.status_validacao === 'pendente_revisao') ? 'preliminar' : 'publicada',
      arquivos: {
        categorias: 'categorias.json', localidades: 'localidades.json', operadoras: 'operadoras.json', produtos: 'produtos.json',
        estabelecimentos: [], coberturas: []
      }
    };
    // Hospedagem (Cloudflare Pages) aceita no máximo 25 MiB por arquivo: UFs grandes saem em partes.
    const LIMITE = 20 * 1024 * 1024;
    const arquivosUF = [];
    const dividir = (uf, nome, lista) => {
      const txt = JSON.stringify(lista);
      const n = Math.max(1, Math.ceil(txt.length / LIMITE));
      if (n === 1) { arquivosUF.push([`uf/${uf}/${nome}.json`, txt]); man.arquivos[nome].push({ uf, url: `uf/${uf}/${nome}.json` }); return; }
      const tam = Math.ceil(lista.length / n);
      for (let i = 0; i < n; i++) {
        const url = `uf/${uf}/${nome}-${i + 1}.json`;
        arquivosUF.push([url, JSON.stringify(lista.slice(i * tam, (i + 1) * tam))]);
        man.arquivos[nome].push({ uf, url });
      }
    };
    for (const uf of [...porUF.keys()].sort()) { dividir(uf, 'estabelecimentos', porUF.get(uf).est); dividir(uf, 'coberturas', porUF.get(uf).cob); }
    const J = (o) => JSON.stringify(o, null, 1);
    const ind = FMData.gerarIndice(p.estabelecimentos.map((e) => FMData.normEstab(e)), versao);
    man.arquivos.indice = 'indice.json';
    d.file('indice.json', JSON.stringify(ind));
    const camposCob = ['produto_id','estabelecimento_id','tipos','observacao','fonte','atualizado_em','status_validacao'];
    const dicCob = [], codigosCob = new Map();
    const codigoCob = (v) => { v = v ?? ''; const k = JSON.stringify(v); if (!codigosCob.has(k)) { codigosCob.set(k, dicCob.length); dicCob.push(v); } return codigosCob.get(k); };
    d.file('indice-coberturas.json', JSON.stringify({versao_dados: versao, campos: camposCob, dicionario: dicCob, linhas: p.coberturas.map(c => camposCob.map(k => codigoCob(c[k])))}));
    man.arquivos.indice_coberturas = 'indice-coberturas.json';
    if (metadados) d.file('metadados.json', JSON.stringify(metadados));
    d.file('manifest.json', J(man));
    const { _origem, _salvo_em, ...cfg } = W.config || {};
    d.file('config.json', J(cfg));
    try { d.file('catalogo-comercial.json', JSON.stringify(await FMData.getJSON('data/catalogo-comercial.json'))); } catch (_) { /* integração opcional */ }
    d.file('categorias.json', J(p.categorias));
    d.file('localidades.json', J(p.localidades));
    d.file('operadoras.json', J(p.operadoras));
    d.file('produtos.json', J(p.produtos));
    for (const [url, txt] of arquivosUF) d.file(url, txt);
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    baixar(`franca-maps-dados-${versao.replace(/[^\w.-]/g, '')}.zip`, blob);
    toast('Pacote gerado. Substitua a pasta data/ no servidor.');
  }

  /* ---------- configuração ---------- */
  function preencherConfig() {
    const c = W.config, f = $('#cfgForm');
    f.estilo.value = c.mapa?.estilo || '';
    f.estilo_alternativo.value = c.mapa?.estilo_alternativo || '';
    f.lat.value = c.mapa?.centro_inicial?.[1] ?? '';
    f.lng.value = c.mapa?.centro_inicial?.[0] ?? '';
    f.zoom.value = c.mapa?.zoom_inicial ?? '';
    f.cluster_raio.value = c.mapa?.cluster_raio ?? 54;
    f.email.value = c.geocodificacao?.email_contato || '';
  }
  async function lerConfig() {
    const f = $('#cfgForm'), c = clone(W.config);
    const n = (v, d) => { const x = Number(String(v).replace(',', '.')); return Number.isFinite(x) && String(v).trim() !== '' ? x : d; };
    c.mapa = { ...c.mapa, estilo: f.estilo.value.trim(), estilo_alternativo: f.estilo_alternativo.value.trim(), centro_inicial: [n(f.lng.value, c.mapa.centro_inicial[0]), n(f.lat.value, c.mapa.centro_inicial[1])], zoom_inicial: n(f.zoom.value, c.mapa.zoom_inicial), cluster_raio: n(f.cluster_raio.value, 54) };
    c.geocodificacao = { ...c.geocodificacao, email_contato: f.email.value.trim() };
    const s = $('#novaSenha').value;
    if (s) c.admin = { ...c.admin, senha_sha256: await sha256(s) };
    return c;
  }

  /* ---------- eventos ---------- */
  function ligar() {
    $('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-sec]'); if (b) ir(b.dataset.sec); });
    $$('[data-ir]').forEach((b) => b.onclick = () => ir(b.dataset.ir));
    $('#impEntidade').addEventListener('change', () => {
      const ent = valorRadio('ent');
      $('#modoPorProduto').hidden = !(ent === 'coberturas' || ent === 'pacote');
      if ($('#modoPorProduto').hidden && valorRadio('modo') === 'por_produto') $('input[name=modo][value=mesclar]').checked = true;
    });
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) lerArquivo(f); });
    $('#arquivo').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) lerArquivo(f); });

    $('#dadosTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-ent]'); if (b) { entTabela = b.dataset.ent; renderTabela(); } });
    let t; $('#dadosBusca').addEventListener('input', () => { clearTimeout(t); t = setTimeout(renderTabela, 150); });
    $('#tabela').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) remover(b.dataset.del); });

    $('#pubLocal').onclick = async () => {
      const { _origem, ...p } = W;
      await FMData.salvarRascunho(p, 'pacote');
      toast('Rascunho ativado. Abra a plataforma neste navegador para conferir.');
      renderPublicar();
    };
    $('#pubDescartar').onclick = async () => {
      await FMData.descartarRascunho('pacote');
      await FMData.descartarRascunho('trabalho');
      W = clone(oficial); W._origem = 'Base publicada no servidor';
      toast('Rascunho descartado. Voltando à base publicada.');
      renderPublicar();
    };
    $('#pubZip').onclick = gerarZip;
    $('#pubJson').onclick = () => baixar(`franca-maps-pacote-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(pacoteExport(), null, 1));
    $$('[data-csv]').forEach((b) => b.onclick = () => {
      const ent = b.dataset.csv, p = pacoteExport();
      baixar(`${ent}.csv`, FMData.toCSV(p[ent], ent === 'estabelecimentos' ? null : undefined), 'text/csv');
    });

    $('#cfgForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const c = await lerConfig();
      W.config = c; await salvarTrabalho();
      baixar('config.json', JSON.stringify(c, null, 2));
      toast('config.json gerado. Substitua data/config.json no servidor.');
    });
    $('#cfgSalvarRasc').onclick = async () => { W.config = await lerConfig(); await salvarTrabalho(); toast('Configuração salva no rascunho. Ative o rascunho em Publicar para testar.'); };
  }

  /* API interna para os módulos do painel (ex.: geocodificação). */
  window.FMAdmin = {
    get W() { return W; },
    salvar: salvarTrabalho,
    toast, baixar, esc, fmt,
    atualizarGeral: renderGeral
  };

  iniciar().then(() => window.dispatchEvent(new Event('fmadmin:pronto'))).catch((e) => { console.error(e); document.body.insertAdjacentHTML('afterbegin', `<div class="val err" style="margin:20px"><b>Falha ao carregar.</b> ${esc(e.message)} — a plataforma precisa ser servida por um servidor web (veja README.md).</div>`); });
})();
