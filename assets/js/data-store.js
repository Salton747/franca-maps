/* França Maps — camada de dados
 * Carrega configuração, manifesto e entidades a partir de /data, aplica o
 * rascunho local publicado pelo painel administrativo (IndexedDB), normaliza,
 * valida e indexa. Nenhuma informação de rede credenciada vive no código.
 */
(function (global) {
  'use strict';

  const ENTIDADES = ['operadoras', 'produtos', 'estabelecimentos', 'coberturas'];
  const CATEGORIAS_VALIDAS = ['hospital', 'pronto_atendimento', 'clinica', 'laboratorio', 'diagnostico', 'administrativo', 'a_classificar'];
  const TIPOS_COBERTURA = {
    internacao: 'Internação',
    hospital_eletivo: 'Hospital eletivo',
    pronto_socorro: 'Pronto-socorro',
    consultas: 'Consultas',
    exames: 'Exames',
    terapias: 'Terapias',
    cirurgias: 'Cirurgias',
    maternidade: 'Maternidade',
    uti: 'UTI', vinculo_hospitalar_ans: 'Vínculo hospitalar ANS', urgencia_emergencia_registrada_ans: 'Urgência/emergência registrada na ANS'
  };

  /* Localização aceita como marcador no mapa (coordenadas cadastrais ou geocodificação revisada no painel). */
  const STATUS_MAPA = ['documentada_cnes', 'documentada_operadora', 'documentada_ans_cnes', 'geocodificada_revisada', 'coordenada_manual_revisada'];
  /* Tipos de rede, derivados SOMENTE de campos existentes na base (ver docs/DADOS.md). */
  const REDES = {
    propria: { nome: 'Rede própria', curto: 'Própria', cor: '#F97316' },
    credenciada: { nome: 'Rede credenciada', curto: 'Credenciada', cor: '#081D36' },
    pendente: { nome: 'Pendente de validação', curto: 'Pendente', cor: '#94A3B8' }
  };
  const FONTES_REDE_PROPRIA = [/nossas-instalacoes/i, /nossas-unidades/i, /hapvida\.com\.br\/unidades/i, /hapvida-expansao-novas-unidades-inauguradas-2025/i];

  function classificarRede(e) {
    if (!e) return 'pendente';
    if (e.status_localizacao === 'candidata_cnes') return 'pendente';
    if (/revisar|encerrad|a_validar/i.test(e.status_operacional || '')) return 'pendente';
    if (/revisar/i.test(e.status_cobertura || '')) return 'pendente';
    const vinc = Array.isArray(e.fontes_vinculo_ans) ? e.fontes_vinculo_ans : [];
    const fonte = String(e.fonte || '');
    if (vinc.some((v) => /pr[óo]prio/i.test(v.tipo_prestador || '')) || FONTES_REDE_PROPRIA.some((r) => r.test(fonte))) return 'propria';
    if (vinc.some(v => /contratualizado/i.test(v.tipo_prestador || ''))) return 'credenciada';
    if (!e.status_validacao || e.status_validacao === 'validada') return 'credenciada';
    return 'pendente';
  }

  /* Coordenada cadastral distante demais do centro de referência do município informado
     (mediana dos pontos documentados). Limite por município: 3 × o percentil 75 das distâncias
     dos seus pontos, entre 25 e 40 km (40 km quando há menos de 8 pontos).
     Não altera a base: só impede que o ponto vire marcador. Coordenadas revisadas no painel não são verificadas. */
  const STATUS_CADASTRAL = ['documentada_cnes', 'documentada_operadora', 'documentada_ans_cnes'];
  function distCentro(e, cidade) {
    if (!e || !cidade || !Array.isArray(cidade.centro) || !Number.isFinite(e.lat) || !Number.isFinite(e.lng)) return null;
    const [lng, lat] = cidade.centro, r = Math.PI / 180;
    const h = Math.sin((e.lat - lat) * r / 2) ** 2 + Math.cos(lat * r) * Math.cos(e.lat * r) * Math.sin((e.lng - lng) * r / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  function limitesCoord(estabs, cidades) {
    const por = new Map();
    for (const e of estabs) {
      if (e.visivel_catalogo === false || !STATUS_CADASTRAL.includes(e.status_localizacao)) continue;
      const d = distCentro(e, cidades.get(String(e.cidade_id)));
      if (d == null) continue;
      if (!por.has(e.cidade_id)) por.set(e.cidade_id, []);
      por.get(e.cidade_id).push(d);
    }
    const lim = new Map();
    for (const [cid, ds] of por) {
      ds.sort((a, b) => a - b);
      lim.set(cid, ds.length >= 8 ? Math.min(40, Math.max(25, 3 * ds[Math.floor(ds.length * 0.75)])) : 40);
    }
    return lim;
  }
  function coordSuspeita(e, cidade, limite = 40) {
    if (!e) return 0;
    if (e.verificacao_geografica === 'fora_municipio') return Math.max(1, Math.round(distCentro(e, cidade) || 0));
    if (e.verificacao_geografica === 'dentro_municipio' || e.verificacao_geografica === 'revisada_painel') return 0;
    if (e.status_localizacao === 'geocodificada_revisada' || e.status_localizacao === 'coordenada_manual_revisada') return 0;
    const d = distCentro(e, cidade);
    return d != null && d > limite ? Math.round(d) : 0;
  }

  function localizavel(e, opcoes = {}) {
    if (!e || !Number.isFinite(e.lat) || !Number.isFinite(e.lng)) return false;
    if (STATUS_MAPA.includes(e.status_localizacao)) return true;
    if (e.status_localizacao === 'candidata_cnes') return !!opcoes.candidatas;
    return !e.status_localizacao && e.status_validacao !== 'pendente_revisao';
  }

  /* ---------- utilitários ---------- */
  const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lista = (v) => Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean)
    : (v == null || v === '') ? [] : String(v).split(/[|;]/).map((x) => x.trim()).filter(Boolean);
  const bool = (v, padrao) => {
    if (v === true || v === false) return v;
    if (v == null || v === '') return padrao;
    return /^(1|sim|s|true|verdadeiro|yes|y|x)$/i.test(String(v).trim());
  };
  const num = (v) => {
    if (v == null || v === '') return null;
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const txt = (v) => (v == null ? '' : String(v).trim());

  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`Falha ao carregar ${url} (${r.status})`);
    return r.json();
  }

  /* ---------- CSV ---------- */
  function detectarDelimitador(linha) {
    const c = { ';': 0, ',': 0, '\t': 0 };
    let aspas = false;
    for (const ch of linha) {
      if (ch === '"') aspas = !aspas;
      else if (!aspas && ch in c) c[ch]++;
    }
    return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
  }

  function parseCSV(texto) {
    texto = String(texto).replace(/^﻿/, '');
    const primeira = texto.split(/\r?\n/, 1)[0] || '';
    const d = detectarDelimitador(primeira);
    const linhas = [];
    let campo = '', linha = [], aspas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (aspas) {
        if (ch === '"') {
          if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false;
        } else campo += ch;
      } else if (ch === '"') aspas = true;
      else if (ch === d) { linha.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && texto[i + 1] === '\n') i++;
        linha.push(campo); campo = '';
        if (linha.some((x) => x !== '')) linhas.push(linha);
        linha = [];
      } else campo += ch;
    }
    linha.push(campo);
    if (linha.some((x) => x !== '')) linhas.push(linha);
    if (!linhas.length) return [];
    const cab = linhas.shift().map((h) => slug(h));
    return linhas.map((l) => Object.fromEntries(cab.map((h, i) => [h, (l[i] ?? '').trim()])));
  }

  function toCSV(linhas, colunas) {
    const esc = (v) => {
      if (Array.isArray(v)) v = v.join('|');
      if (v == null) v = '';
      v = String(v);
      return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    };
    const cols = colunas || [...new Set(linhas.flatMap((l) => Object.keys(l)))];
    return '﻿' + [cols.join(';'), ...linhas.map((l) => cols.map((c) => esc(l[c])).join(';'))].join('\r\n');
  }

  /* ---------- normalização ---------- */
  const normalizar = {
    operadoras: (o) => ({
      id: txt(o.id), nome: txt(o.nome), nome_fantasia: txt(o.nome_fantasia),
      registro_ans: txt(o.registro_ans), cor: txt(o.cor), site: txt(o.site),
      ativo: bool(o.ativo, true)
    }),
    produtos: (p) => ({
      id: txt(p.id), operadora_id: txt(p.operadora_id), nome: txt(p.nome),
      registro_ans: txt(p.registro_ans), segmentacao: txt(p.segmentacao),
      abrangencia: txt(p.abrangencia), acomodacao: txt(p.acomodacao),
      tipo_contratacao: txt(p.tipo_contratacao), registro_operadora_ans: txt(p.registro_operadora_ans), fonte: txt(p.fonte), fator_moderador: txt(p.fator_moderador), aliases_comerciais: lista(p.aliases_comerciais), data_registro: txt(p.data_registro), ativo: bool(p.ativo, true), status_validacao: txt(p.status_validacao)
    }),
    estabelecimentos: (e) => ({
      id: txt(e.id), nome: txt(e.nome), categoria: slug(e.categoria),
      cnes: txt(e.cnes), logradouro: txt(e.logradouro), numero: txt(e.numero),
      complemento: txt(e.complemento), bairro: txt(e.bairro),
      cidade_id: txt(e.cidade_id), cidade: txt(e.cidade), uf: txt(e.uf).toUpperCase(),
      cep: txt(e.cep).replace(/\D/g, ''), lat: num(e.lat), lng: num(e.lng),
      telefone: txt(e.telefone), whatsapp: txt(e.whatsapp), site: txt(e.site),
      horario: txt(e.horario), atendimento_24h: bool(e.atendimento_24h, false),
      especialidades: lista(e.especialidades), servicos: lista(e.servicos),
      fonte: txt(e.fonte), atualizado_em: txt(e.atualizado_em),
      endereco_original: txt(e.endereco_original), categorias_originais: lista(e.categorias_originais),
      status_validacao: txt(e.status_validacao), status_operacional: txt(e.status_operacional), status_cobertura: txt(e.status_cobertura),
      visivel_catalogo: bool(e.visivel_catalogo, true), status_localizacao: txt(e.status_localizacao), metodo_localizacao: txt(e.metodo_localizacao), fonte_localizacao: txt(e.fonte_localizacao), data_localizacao: txt(e.data_localizacao), nota_localizacao: txt(e.nota_localizacao), codigo_ibge_municipio: txt(e.codigo_ibge_municipio), endereco_cnes: txt(e.endereco_cnes), endereco_fonte_anterior: txt(e.endereco_fonte_anterior), cnes_candidato: txt(e.cnes_candidato), nome_cnes: txt(e.nome_cnes), registro_pai_ids: lista(e.registro_pai_ids), filiais_candidatas_ids: lista(e.filiais_candidatas_ids), motivos_candidatura: lista(e.motivos_candidatura), fontes_vinculo_ans: Array.isArray(e.fontes_vinculo_ans) ? e.fontes_vinculo_ans : [], notas_validacao: Array.isArray(e.notas_validacao) ? e.notas_validacao : [],
      verificacao_geografica: txt(e.verificacao_geografica), coordenada_anterior_v9: e.coordenada_anterior_v9 || null, precisao_localizacao: txt(e.precisao_localizacao), foto: txt(e.foto), foto_url: txt(e.foto_url), foto_fonte: txt(e.foto_fonte), foto_tipo_fonte: txt(e.foto_tipo_fonte), foto_autor: txt(e.foto_autor), foto_licenca: txt(e.foto_licenca), foto_licenca_url: txt(e.foto_licenca_url), horario_cnes: txt(e.horario_cnes), fonte_horario_cnes: txt(e.fonte_horario_cnes), servicos_cnes: lista(e.servicos_cnes), fonte_servicos_cnes: txt(e.fonte_servicos_cnes), auditoria_odonto: txt(e.auditoria_odonto), auditoria_v8: Array.isArray(e.auditoria_v8) ? e.auditoria_v8 : [], aliases_v8: Array.isArray(e.aliases_v8) ? e.aliases_v8 : [], duplicado_de: txt(e.duplicado_de), cnes_dados_fonte: txt(e.cnes_dados_fonte), cnpj_cnes: txt(e.cnpj_cnes), telefone_pendente_revisao: txt(e.telefone_pendente_revisao), foto_atualizada_em: txt(e.foto_atualizada_em)
    }),
    coberturas: (c) => ({
      produto_id: txt(c.produto_id), estabelecimento_id: txt(c.estabelecimento_id),
      tipos: lista(c.tipos).map(slug), observacao: txt(c.observacao),
      fonte: txt(c.fonte), atualizado_em: txt(c.atualizado_em), status_validacao: txt(c.status_validacao)
    })
  };

  function normEstab(e) {
    const n = normalizar.estabelecimentos(e);
    n.rede = REDES[e.rede] ? e.rede : classificarRede(n);
    n.ans = n.fontes_vinculo_ans.length ? [...new Set(n.fontes_vinculo_ans.map((v) => String(v.registro_ans || '')).filter(Boolean))].join('|') : txt(e.ans);
    return n;
  }

  function normalizarPacote(p) {
    const out = {};
    for (const k of ENTIDADES) out[k] = (k === 'coberturas' && p._cobNormalizadas) ? p[k] : (p[k] || []).map(k === 'estabelecimentos' ? normEstab : normalizar[k]);
    out.categorias = p.categorias || [];
    out.localidades = p.localidades || { estados: [], cidades: [] };
    return out;
  }

  /* ---------- validação ---------- */
  function validar(p) {
    const erros = [], avisos = [];
    const ids = {};
    for (const k of ['operadoras', 'produtos', 'estabelecimentos']) {
      ids[k] = new Set();
      p[k].forEach((r, i) => {
        if (!r.id) erros.push({ entidade: k, linha: i + 1, msg: 'Registro sem identificador (id).' });
        else if (ids[k].has(r.id)) erros.push({ entidade: k, linha: i + 1, id: r.id, msg: 'Identificador duplicado.' });
        else ids[k].add(r.id);
        if (!r.nome) erros.push({ entidade: k, linha: i + 1, id: r.id, msg: 'Nome em branco.' });
      });
    }
    p.produtos.forEach((r, i) => {
      if (!ids.operadoras.has(r.operadora_id))
        erros.push({ entidade: 'produtos', linha: i + 1, id: r.id, msg: `Operadora "${r.operadora_id}" não encontrada.` });
    });
    const cidades = new Set((p.localidades.cidades || []).map((c) => c.id));
    p.estabelecimentos.forEach((r, i) => {
      if (!CATEGORIAS_VALIDAS.includes(r.categoria))
        erros.push({ entidade: 'estabelecimentos', linha: i + 1, id: r.id, msg: `Categoria inválida "${r.categoria}". Use: ${CATEGORIAS_VALIDAS.join(', ')}.` });
      if (r.lat == null || r.lng == null) {
        const destino = r.lat == null && r.lng == null && r.status_validacao === 'pendente_revisao' ? avisos : erros;
        destino.push({ entidade: 'estabelecimentos', linha: i + 1, id: r.id, msg: 'Sem coordenadas (lat/lng): somente catálogo, sem marcador.' });
      }
      else if (r.lat < -34.5 || r.lat > 6 || r.lng < -74.5 || r.lng > -28.5)
        erros.push({ entidade: 'estabelecimentos', linha: i + 1, id: r.id, msg: 'Coordenadas fora do território brasileiro (verifique se lat/lng estão invertidas).' });
      if (!r.uf) avisos.push({ entidade: 'estabelecimentos', linha: i + 1, id: r.id, msg: 'UF em branco.' });
      if (r.cidade_id && cidades.size && !cidades.has(r.cidade_id))
        avisos.push({ entidade: 'estabelecimentos', linha: i + 1, id: r.id, msg: `Cidade ${r.cidade_id} não cadastrada em localidades.` });
      if (!r.cidade_id && !r.cidade) avisos.push({ entidade: 'estabelecimentos', linha: i + 1, id: r.id, msg: 'Cidade em branco.' });
    });
    const par = new Set();
    p.coberturas.forEach((c, i) => {
      if (!ids.produtos.has(c.produto_id))
        erros.push({ entidade: 'coberturas', linha: i + 1, msg: `Produto "${c.produto_id}" não encontrado.` });
      if (!ids.estabelecimentos.has(c.estabelecimento_id))
        erros.push({ entidade: 'coberturas', linha: i + 1, msg: `Estabelecimento "${c.estabelecimento_id}" não encontrado.` });
      const k = c.produto_id + '|' + c.estabelecimento_id;
      if (par.has(k)) avisos.push({ entidade: 'coberturas', linha: i + 1, msg: `Relação duplicada ${k}.` });
      par.add(k);
      c.tipos.forEach((t) => { if (!TIPOS_COBERTURA[t]) avisos.push({ entidade: 'coberturas', linha: i + 1, msg: `Tipo de cobertura não padronizado "${t}".` }); });
    });
    const estabComCob = new Set(p.coberturas.map(c => c.estabelecimento_id));
    const semCob = p.estabelecimentos.filter(e => !estabComCob.has(e.id)).length;
    if (p.estabelecimentos.length && semCob)
      avisos.push({ entidade: 'estabelecimentos', msg: `${semCob} estabelecimento(s) sem nenhuma cobertura vinculada.` });
    return { erros, avisos };
  }

  /* ---------- índices ---------- */
  function indexar(p) {
    const ix = {
      operadora: new Map(p.operadoras.map((o) => [o.id, o])),
      produto: new Map(p.produtos.map((x) => [x.id, x])),
      estab: new Map(p.estabelecimentos.map((e) => [e.id, e])),
      categoria: new Map(p.categorias.map((c) => [c.id, c])),
      cidade: new Map((p.localidades.cidades || []).map((c) => [c.id, c])),
      estado: new Map((p.localidades.estados || []).map((e) => [e.uf, e])),
      prodPorEstab: new Map(),   // estabelecimento_id -> Map(produto_id -> cobertura)
      estabPorProd: new Map(),   // produto_id -> Set(estabelecimento_id)
      prodPorOper: new Map()     // operadora_id -> [produto]
    };
    for (const pr of p.produtos) {
      if (!ix.prodPorOper.has(pr.operadora_id)) ix.prodPorOper.set(pr.operadora_id, []);
      ix.prodPorOper.get(pr.operadora_id).push(pr);
    }
    for (const c of p.coberturas) {
      const pr = ix.produto.get(c.produto_id);
      if (!pr || pr.ativo === false || !ix.estab.has(c.estabelecimento_id)) continue;
      if (!ix.prodPorEstab.has(c.estabelecimento_id)) ix.prodPorEstab.set(c.estabelecimento_id, new Map());
      ix.prodPorEstab.get(c.estabelecimento_id).set(c.produto_id, c);
      if (!ix.estabPorProd.has(c.produto_id)) ix.estabPorProd.set(c.produto_id, new Set());
      ix.estabPorProd.get(c.produto_id).add(c.estabelecimento_id);
    }
    for (const e of p.estabelecimentos) {
      e._busca = semAcento([e.nome, e.bairro, e.cidade, e.uf, e.logradouro, e.endereco_original, e.cep, ...(e.especialidades || [])].join(' '));
      if (!e.cidade && e.cidade_id && ix.cidade.has(e.cidade_id)) e.cidade = ix.cidade.get(e.cidade_id).nome;
    }
    return ix;
  }

  /* ---------- rascunho local (IndexedDB) ---------- */
  const DB = 'franca-maps', STORE = 'rascunho';
  function abrirDB() {
    return new Promise((res, rej) => {
      if (!('indexedDB' in global)) return rej(new Error('IndexedDB indisponível'));
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  }
  async function lerRascunho(chave = 'pacote') {
    try {
      const db = await abrirDB();
      return await new Promise((res) => {
        const rq = db.transaction(STORE).objectStore(STORE).get(chave);
        rq.onsuccess = () => res(rq.result || null);
        rq.onerror = () => res(null);
      });
    } catch (_) { return null; }
  }
  async function salvarRascunho(pacote, chave = 'pacote') {
    const db = await abrirDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ ...pacote, _salvo_em: new Date().toISOString() }, chave);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  }
  async function descartarRascunho(chave = 'pacote') {
    try {
      const db = await abrirDB();
      await new Promise((res) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(chave); tx.oncomplete = res; tx.onerror = res; });
    } catch (_) { /* nada */ }
  }

  /* ---------- índice leve (data/indice.json) ----------
   * Arquivo DERIVADO da base: só os campos necessários para mapa, lista, busca e filtros.
   * A ficha completa de cada unidade é lida do arquivo da UF quando aberta.
   * Gerado pelo painel (pacote .zip) ou por `node tools/gerar-indice.js`.
   */
  const CAMPOS_INDICE = ['id', 'nome', 'categoria', 'uf', 'cidade_id', 'cidade', 'bairro', 'logradouro', 'numero', 'cep', 'lat', 'lng', 'rede', 'status_localizacao', 'status_validacao', 'visivel_catalogo', 'ans', 'foto', 'verificacao_geografica'];
  function gerarIndice(estabelecimentos, versao) {
    const r6 = (v) => (Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null);
    return {
      versao_dados: versao, gerado_em: new Date().toISOString(), campos: CAMPOS_INDICE,
      linhas: estabelecimentos.map((e0) => {
        const e = e0.rede ? e0 : normEstab(e0);
        return CAMPOS_INDICE.map((c) => c === 'lat' || c === 'lng' ? r6(e[c]) : c === 'visivel_catalogo' ? (e[c] === false ? 0 : 1) : (e[c] ?? ''));
      })
    };
  }
  function lerIndice(ind) {
    const cs = ind.campos;
    return ind.linhas.map((l) => {
      const o = {};
      cs.forEach((c, i) => { o[c] = l[i]; });
      o.visivel_catalogo = o.visivel_catalogo !== 0;
      return o;
    });
  }

  /* ---------- carga principal ---------- */
  async function carregar(opcoes = {}) {
    const base = opcoes.base || 'data/';
    const progresso = opcoes.progresso || (() => {});
    let config = await getJSON(base + 'config.json');
    const manifesto = await getJSON(base + 'manifest.json');
    const arq = manifesto.arquivos;
    const particoes = (v) => (Array.isArray(v) ? v : [{ url: v }]);
    progresso(0.1, 'Configuração carregada');

    const [categorias, localidades] = await Promise.all([getJSON(base + arq.categorias), getJSON(base + arq.localidades)]);
    let bruto = { categorias, localidades };
    let origem = 'oficial', parcial = false;

    const rascunho = opcoes.ignorarRascunho ? null : await lerRascunho();
    if (opcoes.demo) {
      const d = await getJSON(opcoes.demoUrl || 'demo/dados-teste.json');
      Object.assign(bruto, d);
      origem = 'teste';
    } else if (rascunho) {
      Object.assign(bruto, rascunho);
      if (rascunho.localidades) bruto.localidades = rascunho.localidades;
      if (rascunho.config) config = rascunho.config;
      origem = 'rascunho';
    } else {
      const [operadoras, produtos] = await Promise.all([getJSON(base + arq.operadoras), getJSON(base + arq.produtos)]);
      progresso(0.2, 'Operadoras e produtos carregados');
      const baixarCoberturas = () => Promise.all(particoes(arq.coberturas).map((x) => getJSON(base + x.url)));
      const cobP = !opcoes.completo && arq.indice_coberturas
        ? getJSON(base + arq.indice_coberturas).then((ind) => {
          if (ind.versao_dados !== manifesto.versao_dados) return baixarCoberturas();
          /* Decodifica já no formato normalizado (tipos normalizados uma vez por valor do dicionário). */
          const dic = ind.dicionario, campos = ind.campos, pos = Object.fromEntries(campos.map((c, i) => [c, i]));
          const cacheTipos = new Map(), txtD = (k) => { const v = dic[k]; return v == null ? '' : String(v).trim(); };
          const tiposDe = (k) => { if (!cacheTipos.has(k)) cacheTipos.set(k, lista(dic[k]).map(slug)); return cacheTipos.get(k); };
          const iP = pos.produto_id, iE = pos.estabelecimento_id, iT = pos.tipos, iO = pos.observacao, iF = pos.fonte, iA = pos.atualizado_em, iS = pos.status_validacao;
          const linhas = ind.linhas.map((l) => ({ produto_id: txtD(l[iP]), estabelecimento_id: txtD(l[iE]), tipos: tiposDe(l[iT]), observacao: txtD(l[iO]), fonte: txtD(l[iF]), atualizado_em: txtD(l[iA]), status_validacao: txtD(l[iS]) }));
          linhas._normalizadas = true;
          return [linhas];
        }).catch(baixarCoberturas)
        : baixarCoberturas();
      let est = null;
      if (arq.indice && !opcoes.completo) {
        try {
          const ind = await getJSON(base + arq.indice);
          if (ind.versao_dados === manifesto.versao_dados) { est = lerIndice(ind); parcial = true; }
        } catch (_) { /* volta para a carga completa */ }
      }
      if (!est) {
        const ps = particoes(arq.estabelecimentos);
        let feitos = 0;
        est = (await Promise.all(ps.map((x) => getJSON(base + x.url).then((r) => { feitos++; progresso(0.2 + 0.6 * feitos / ps.length, `Carregando estabelecimentos · ${feitos}/${ps.length} estados`); return r; })))).flat();
      }
      progresso(0.85, 'Carregando coberturas');
      const cobs = await cobP;
      Object.assign(bruto, { operadoras, produtos, estabelecimentos: est, coberturas: cobs.length === 1 && cobs[0]._normalizadas ? cobs[0] : cobs.flat(), _cobNormalizadas: cobs.length === 1 && !!cobs[0]._normalizadas });
    }
    progresso(0.92, 'Organizando a rede');
    const pacote = normalizarPacote(bruto);
    if (parcial) pacote.estabelecimentos.forEach((e) => { e._parcial = true; });
    const indice = indexar(pacote);

    /* Completa as fichas de uma UF (carregadas sob demanda). */
    const cacheUF = new Map();
    function detalharUF(uf) {
      if (!parcial) return Promise.resolve();
      if (cacheUF.has(uf)) return cacheUF.get(uf);
      // Uma UF pode ter várias partes (limite de 25 MiB por arquivo da hospedagem).
      const partes = particoes(arq.estabelecimentos).filter((x) => x.uf === uf);
      const pr = !partes.length ? Promise.resolve() : Promise.all(partes.map((x) => getJSON(base + x.url))).then((listas) => {
        for (const bruto of listas.flat()) {
          const alvo = indice.estab.get(String(bruto.id));
          if (!alvo) continue;
          const busca = alvo._busca;
          Object.assign(alvo, normEstab(bruto), { _parcial: false, _busca: busca });
        }
      }).catch((err) => { cacheUF.delete(uf); throw err; });
      cacheUF.set(uf, pr);
      return pr;
    }
    return { config, manifesto, pacote, indice, origem, parcial, detalharUF, rascunho: rascunho ? { salvo_em: rascunho._salvo_em } : null };
  }

  global.FMData = {
    ENTIDADES, CATEGORIAS_VALIDAS, TIPOS_COBERTURA, STATUS_MAPA, REDES, CAMPOS_INDICE,
    classificarRede, localizavel, coordSuspeita, limitesCoord, normEstab, gerarIndice, lerIndice,
    carregar, normalizarPacote, normalizar, validar, indexar,
    parseCSV, toCSV, getJSON, slug, semAcento,
    lerRascunho, salvarRascunho, descartarRascunho
  };
})(window);
