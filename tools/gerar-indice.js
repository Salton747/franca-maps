#!/usr/bin/env node
/* Gera data/indice.json a partir da base completa (data/uf/XX/estabelecimentos.json).
 * Uso: node tools/gerar-indice.js   (rodar na pasta franca-maps após editar os dados à mão)
 * O painel administrativo já gera este arquivo automaticamente no pacote .zip.
 */
'use strict';
const fs = require('fs');
const path = require('path');
global.window = global;
require(path.join(__dirname, '..', 'assets', 'js', 'data-store.js'));
const FM = global.FMData;
const dir = path.join(__dirname, '..', 'data');
const ler = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const man = ler('manifest.json');
const parts = Array.isArray(man.arquivos.estabelecimentos) ? man.arquivos.estabelecimentos : [{ url: man.arquivos.estabelecimentos }];
const est = parts.flatMap((p) => ler(p.url));
const ind = FM.gerarIndice(est, man.versao_dados);
fs.writeFileSync(path.join(dir, 'indice.json'), JSON.stringify(ind));
man.arquivos.indice = 'indice.json';
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(man, null, 1));
const cont = {};
for (const l of ind.linhas) { const r = l[ind.campos.indexOf('rede')]; cont[r] = (cont[r] || 0) + 1; }
console.log(`indice.json: ${ind.linhas.length} registros, versão ${man.versao_dados}`, cont);
// Índice de cobertura compacto: preserva todos os campos e elimina repetição de strings.
// Admin continua usando arquivos oficiais por UF.
const cob = man.arquivos.coberturas.flatMap(p=>ler(p.url));
const campos = ['produto_id','estabelecimento_id','tipos','observacao','fonte','atualizado_em','status_validacao'];
const dic = [], memo = new Map();
function codigo(v) { v = v ?? ''; const k = JSON.stringify(v); if(!memo.has(k)){ memo.set(k,dic.length);dic.push(v); } return memo.get(k); }
const compacto = {versao_dados:man.versao_dados, campos, dicionario:dic, linhas:cob.map(c=>campos.map(f=>codigo(c[f])))};
fs.writeFileSync(path.join(dir,'indice-coberturas.json'),JSON.stringify(compacto));
man.arquivos.indice_coberturas='indice-coberturas.json';
fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(man,null,1));
console.log('indice-coberturas.json:',cob.length,'relações');
