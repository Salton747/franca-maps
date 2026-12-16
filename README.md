# França Maps V9 — uso interno

**Versão de dezembro de 2026:** consulte [ATUALIZACAO-V9.md](docs/ATUALIZACAO-V9.md) para dados, limites, integração com Cotador e instruções de publicação. O restante documenta as versões anteriores.

**Atualização documental nacional de 15/12/2026.** Consulte [ATUALIZACAO-V8.md](docs/ATUALIZACAO-V8.md) para totais, fontes, critérios e pendências. Números e descrições de versões anteriores abaixo são históricos.

Ferramenta comercial interna da **Corretora e Assessoria França**: vendedores e corretores consultam, comparam e exportam em PDF as redes de atendimento dos planos de saúde.

> **Sua saúde, mais perto de você.**

A plataforma é 100% estática (HTML, CSS, JavaScript e arquivos JSON). Não depende de banco de dados nem de servidor de aplicação: qualquer hospedagem de site estático serve (Hostinger, Netlify, Vercel, Cloudflare Pages, Amazon S3, um servidor Apache/Nginx).

## Estrutura

```
franca-maps/
├── index.html                 Plataforma pública (mapa)
├── admin.html                 Painel administrativo
├── assets/
│   ├── css/app.css            Interface da plataforma
│   ├── css/admin.css          Interface do painel
│   ├── js/data-store.js       Camada de dados: carga, normalização, validação, índices, CSV
│   ├── js/app.js              Aplicação do mapa
│   ├── js/admin.js            Painel administrativo
│   ├── js/admin-geocodificacao.js  Ferramenta de geocodificação dos pendentes
│   ├── js/pdf.js              Exportação em PDF (ficha da unidade e rede da cidade)
│   ├── img/                   Logotipo e favicon
│   └── vendor/                MapLibre GL JS 4.7.1, JSZip 3.10.1, jsPDF 2.5.2 e AutoTable 3.8.4 (cópias locais)
├── data/                      TODA a informação de rede fica aqui
│   ├── config.json            Mapa, geocodificação e senha do painel
│   ├── manifest.json          Índice dos arquivos de dados (particionado por UF)
│   ├── indice.json            Índice leve DERIVADO (mapa, lista, busca e filtros)
│   ├── metadados.json         Origem, fontes e limites da base documental
│   ├── categorias.json        Hospital, pronto atendimento, clínica, laboratório
│   ├── localidades.json       Estados e cidades (código IBGE, centro, zoom)
│   ├── operadoras.json
│   ├── produtos.json
│   └── uf/XX/estabelecimentos.json, uf/XX/coberturas.json   (27 UFs)
├── tools/gerar-indice.js      Regenera data/indice.json após editar a base à mão
├── modelos/                   Planilhas-modelo (CSV) para preencher a base
└── docs/
    └── DADOS.md               Dicionário de dados e regras de importação
```

## Colocar no ar

1. Envie a pasta inteira para a hospedagem.
2. Proteja também `index.html`, se a hospedagem for pública: a ferramenta é de uso interno (o `noindex` já impede a indexação por buscadores).
3. Proteja `admin.html` no servidor (autenticação do hospedeiro ou regra de acesso por IP). O painel tem uma senha própria, mas ela é só uma barreira de interface.
4. Importe a base oficial pelo painel e publique (veja abaixo).

Para testar no computador, sirva a pasta por HTTP (abrir o arquivo direto com duplo clique não funciona, porque o navegador bloqueia a leitura dos JSON):

```bash
cd franca-maps
python3 -m http.server 8080
# abra http://localhost:8080
```

## Atualizar a rede credenciada

1. Abra `admin.html` → **Importar**.
2. Escolha a entidade (ou "Pacote completo" em JSON), o modo (mesclar, substituir ou substituir a rede dos produtos do arquivo) e envie o CSV/JSON.
3. Confira a pré-visualização: novos, atualizados, removidos, erros e avisos. Registros com erro bloqueiam a aplicação.
4. **Publicar → Ativar rascunho** para conferir na plataforma (somente no seu navegador, com aviso azul).
5. **Publicar → Baixar pacote .zip** e substitua a pasta `data/` no servidor. Pronto: todos passam a ver a base nova. O código visual não é tocado.

## Mapa

- Biblioteca: **MapLibre GL JS** (copiada em `assets/vendor`).
- Mapa base: **OpenFreeMap** (estilo *Positron*), gratuito e sem chave, com dados do OpenStreetMap. Para trocar de provedor (MapTiler, Stadia, servidor próprio), altere `mapa.estilo` no `config.json`.
- Busca de endereço: **Nominatim** (OpenStreetMap); CEP: **ViaCEP**. Para volume alto, troque `geocodificacao.url` por um serviço contratado ou próprio. Preencha `geocodificacao.email_contato`, como pede a política de uso do Nominatim.

## Uso comercial (V6)

- **Estado e cidade** ficam em destaque no topo. Ao escolher a cidade, o mapa se ajusta às unidades dela e o painel mostra a rede completa, com a contagem por categoria.
- **Cores por categoria:** hospital (azul-marinho), pronto atendimento (laranja), clínica (azul), laboratório (verde-petróleo) e diagnóstico (violeta). As cores são de apresentação e não alteram `categorias.json`.
- **Sem hospital na cidade:** aparece "Nenhum hospital localizado nesta cidade" com o botão "Ver a opção mais próxima", que lista os 20 hospitais mais próximos em linha reta a partir do centro de referência da cidade, respeitando os filtros de tipo de rede, operadora e plano.
- **Ficha da unidade:** nome, categoria, endereço completo, telefone, horário, especialidades, serviços, CNES, localização, rede, planos atendidos e vínculo na ANS, com rota no Google Maps e o botão "Baixar PDF desta unidade". Campos vazios aparecem como "Não informado na base".
- **PDF da cidade:** "Baixar rede de atendimento em PDF" gera um A4 com a identidade da França, as unidades organizadas por categoria, a numeração das páginas e a data de atualização da base, respeitando os filtros aplicados.
- **Sem WhatsApp e sem cotação:** a ferramenta é de uso interno. As chaves `contato` e `cotador` do `config.json` foram mantidas, mas não são usadas.

### Como a situação dos dados aparece

| Selo | Significado |
|---|---|
| Registrado na ANS | A operadora informou o vínculo com o estabelecimento no cadastro de prestadores da ANS (próprio ou contratualizado). **Não** confirma cobertura de plano. |
| Publicado pela operadora | A unidade consta das páginas de unidades próprias da operadora. |
| Documentado no guia · a confirmar | O plano consta do guia de rede Linha Metais (out/2026). Atualidade a confirmar. |
| Pendente de validação | Sem evidência de vínculo. |

O filtro por plano usa somente os planos documentados no guia. O vínculo da unidade com a operadora nunca é tratado como cobertura de plano. Na base V4 nenhuma cobertura por plano está confirmada, e a ficha e os PDFs informam isso.

## Base V4 e desempenho

- A plataforma usa somente a base V4 (14.608 registros; 13.394 visíveis; 12.526 com coordenadas cadastrais no mapa). Os dados fictícios de demonstração foram removidos.
- **Carga rápida:** ao abrir, a plataforma lê `data/indice.json` (cerca de 3 MB, ~0,7 MB com compressão gzip do servidor) em vez dos 27 MB da base completa. A ficha completa de uma unidade (vínculos ANS, observações, notas) é lida do arquivo da UF só quando a ficha é aberta.
- O índice é **derivado** da base. O painel gera um novo a cada pacote `.zip`. Se a base for editada à mão, rode `node tools/gerar-indice.js`. Se a versão do índice não bater com `manifest.json`, a plataforma ignora o índice e carrega a base completa (mais lenta, mas sempre correta).
- **Mapa:** os pontos individuais são desenhados pela GPU (camada de símbolos do MapLibre). O agrupamento é dinâmico (supercluster do MapLibre): os grupos se desfazem conforme o zoom e só os grupos visíveis viram elementos HTML, com o anel colorido por categoria.
- Ative a compressão gzip/brotli para `.json` na hospedagem; a maioria já faz isso por padrão.

## Tipos de rede

Calculados a partir de campos existentes da base, sem inventar nada (regra em `data-store.js → classificarRede`):

| Tipo | Regra |
|---|---|
| Rede própria | vínculo ANS com `tipo_prestador` = "Próprio", ou registro vindo das páginas de unidades próprias da operadora (`nossas-instalacoes`, `nossas-unidades`, `hapvida.com.br/unidades`) |
| Rede credenciada | vínculo ANS de outro tipo (ex.: "Contratualizado") ou presença no guia documental da Linha Metais |
| Pendente de validação | filiais candidatas do CNES, registros com status operacional ou de cobertura "a revisar", e registros sem nenhuma das evidências acima |

No mapa: rede própria tem um selo laranja com estrela no marcador; pendente tem marcador branco com contorno tracejado. Registros sem coordenada segura nunca viram marcador; aparecem só na lista ("sem localização no mapa").

## Geocodificação dos pendentes

`admin.html` → **Geocodificação** lista os registros visíveis que ainda não estão no mapa (868 na V4; 273 com endereço). A ferramenta consulta o Nominatim a partir do endereço cadastrado, no máximo uma consulta por segundo, e classifica cada resultado como confiança alta, média ou baixa (mesmo município e UF, número de porta, distância do centro de referência). Nada é gravado sem aprovação. Também é possível informar uma coordenada manualmente, com a fonte obrigatória. As coordenadas aprovadas entram no rascunho como `geocodificada_revisada` ou `coordenada_manual_revisada` e são publicadas pelo pacote `.zip`. O relatório CSV registra cada decisão.

## Link compartilhável

O estado da navegação vai na URL: `uf`, `cidade`, `cat`, `rede`, `op`, `prod`, `modo=comparar`, `cmp`, `u` (unidade aberta), `c` e `z` (centro e zoom). A localização do usuário nunca entra no link.

## Expansão nacional

- Novas cidades: importe `cidades.csv` (código IBGE, nome, UF, lat, lng, zoom). Estados novos são criados automaticamente.
- Estabelecimentos e coberturas já são gravados **por UF** (`data/uf/SP/...`, `data/uf/MG/...`). O pacote .zip do painel faz essa divisão sozinho.
- Os identificadores (`op_…`, `pr_…`, `es_…`) são estáveis e independentes de nome, então a mesma unidade pode ser atualizada sem quebrar links compartilhados.

## Base V3 integrada (preliminar)

- 1.250 registros, sendo 1.238 visíveis no catálogo; 12 internos/bloqueados.
- 5.838 relações documentais com os 6 rótulos da Linha Metais, vigência outubro/2026; 26 UFs com registros (Roraima pendente).
- Não há coordenadas verificadas de estabelecimentos. Não há marcadores na base V3; lista, busca e filtros independem dos pins. O mapa continua usando MapLibre.
- 268 registros possuem endereço documentado (não geocodificado); 982 não têm endereço completo. Não atribuir a eles coordenadas de municípios.
- O arquivo original está em docs/CATALOGO_V3_ORIGINAL.json. O painel aceita o pacote JSON adaptado desta versão com dados pendentes (gera avisos).
- Não publicar como rede validada. Validar endereços/funcionamento, confirmar cobertura por produto/contrato e proteger index.html e admin.html na hospedagem.
- A validação estrutural do carregador de dados foi executada sem erros; o teste visual de navegador não pôde ser concluído neste ambiente (binário Chromium indisponível).


## Base geográfica V4
Veja [documentação da atualização V4](docs/ATUALIZACAO-GEOGRAFICA-V4.md). A rede é preliminar; vínculos de operadora não são coberturas de todos os produtos.
