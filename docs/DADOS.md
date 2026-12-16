# Dicionário de dados · França Maps

Este documento define o formato que a base oficial deve seguir. Ele serve como especificação para quem for preparar os dados (planilhas ou JSON).

## Regras gerais

- **Identificadores únicos e estáveis.** Use letras minúsculas, números e `_`. Prefixos recomendados: `op_` (operadora), `pr_` (produto), `es_` (estabelecimento). Nunca reutilize um id para outra coisa.
- **Não invente dados.** Campos sem informação oficial ficam em branco. A interface omite o que está vazio.
- **CSV:** primeira linha com o nome das colunas; separador `;` (recomendado) ou `,`; codificação UTF-8. Listas dentro de uma célula usam `|` (ex.: `Cardiologia|Pediatria`).
- **Coordenadas:** graus decimais com ponto (`-16.6869`). `lat` fica entre -34 e 6; `lng` entre -74 e -28. O painel avisa se estiverem trocadas.
- **Booleanos:** `sim`/`não`, `1`/`0` ou `true`/`false`.

## operadoras

| coluna | obrigatório | exemplo / regra |
|---|---|---|
| id | sim | `op_exemplo` |
| nome | sim | razão social ou nome comercial |
| nome_fantasia | não | exibido no lugar do nome quando preenchido |
| registro_ans | não | número de registro na ANS |
| cor | não | cor da marca em hexadecimal, usada na ficha (`#0B2A55`) |
| site | não | |
| ativo | não | padrão `sim` |

## produtos

| coluna | obrigatório | exemplo / regra |
|---|---|---|
| id | sim | `pr_exemplo_enfermaria` |
| operadora_id | sim | id existente em operadoras |
| nome | sim | nome comercial do produto |
| registro_ans | não | registro do produto na ANS |
| segmentacao | não | ex.: Ambulatorial + Hospitalar com obstetrícia |
| abrangencia | não | ex.: Grupo de municípios, Estadual, Nacional |
| acomodacao | não | Enfermaria ou Apartamento |
| tipo_contratacao | não | Individual/Familiar, Coletivo empresarial, Coletivo por adesão |
| ativo | não | `não` esconde o produto e suas coberturas |

## estabelecimentos

| coluna | obrigatório | exemplo / regra |
|---|---|---|
| id | sim | `es_exemplo` |
| nome | sim | |
| categoria | sim | `hospital`, `pronto_atendimento`, `clinica` ou `laboratorio` |
| cnes | não | código CNES |
| logradouro, numero, complemento, bairro | não | |
| cidade_id | recomendado | código IBGE de 7 dígitos (Goiânia `5208707`, Aparecida de Goiânia `5201405`) |
| cidade | não | nome; preenchido automaticamente a partir de cidade_id |
| uf | sim | sigla (`GO`); define a partição do arquivo |
| cep | não | só números |
| lat, lng | sim | coordenadas da entrada da unidade |
| telefone, whatsapp, site | não | |
| horario | não | texto livre (ex.: `Seg a sex, 7h às 19h`) |
| atendimento_24h | não | `sim`/`não` |
| especialidades | não | lista separada por `|` |
| servicos | não | lista separada por `|` |
| fonte | não | origem da informação (ex.: `Guia médico Operadora X, nov/2026`) |
| atualizado_em | não | data da conferência (`2026-12-15`) |

## coberturas

Cada linha diz que **um produto cobre um estabelecimento**.

| coluna | obrigatório | exemplo / regra |
|---|---|---|
| produto_id | sim | id existente em produtos |
| estabelecimento_id | sim | id existente em estabelecimentos |
| tipos | não | lista separada por `|`: `internacao`, `pronto_socorro`, `consultas`, `exames`, `terapias`, `cirurgias`, `maternidade`, `uti` |
| observacao | não | ex.: `Somente maternidade` |
| fonte, atualizado_em | não | |

A chave de uma cobertura é o par `produto_id + estabelecimento_id`. No modo **Substituir a rede dos produtos do arquivo**, todas as coberturas antigas dos produtos presentes no arquivo são apagadas antes da importação. Use esse modo quando a operadora enviar o guia médico completo de um produto.

## cidades

| coluna | obrigatório | regra |
|---|---|---|
| id | sim | código IBGE |
| nome | sim | |
| uf | sim | |
| lat, lng | sim | centro usado ao focar a cidade |
| zoom | não | padrão 12 |

## Pacote completo (JSON)

```json
{
  "operadoras": [ { "id": "op_…", "nome": "…" } ],
  "produtos": [ { "id": "pr_…", "operadora_id": "op_…", "nome": "…" } ],
  "estabelecimentos": [ { "id": "es_…", "nome": "…", "categoria": "hospital", "uf": "GO", "cidade_id": "5208707", "lat": -16.0, "lng": -49.0 } ],
  "coberturas": [ { "produto_id": "pr_…", "estabelecimento_id": "es_…", "tipos": ["internacao", "pronto_socorro"] } ],
  "localidades": { "cidades": [ { "id": "5208707", "nome": "Goiânia", "uf": "GO", "centro": [-49.2648, -16.6869], "zoom": 11.6 } ] }
}
```

## Validações automáticas

O painel bloqueia a importação quando encontra: id ausente ou duplicado, nome em branco, produto apontando para operadora inexistente, categoria fora da lista, coordenada ausente ou fora do Brasil, cobertura apontando para produto ou estabelecimento inexistente.

Também emite avisos, sem bloquear, para: UF em branco, cidade não cadastrada, cobertura duplicada, tipo de cobertura fora do padrão e estabelecimento sem nenhuma cobertura.

## Extensão de integração da base preliminar V3 (15/12/2026)

A base documental contém observações de prestadores, não uma lista de unidades físicas validadas. Para não fabricar localização, foi acrescentado suporte ao registro **pendente de revisão**: `status_validacao: "pendente_revisao"`, `lat: null`, `lng: null`. Isso gera aviso, não erro; aparece somente no catálogo quando `visivel_catalogo: true`. Não gera pin, rota nem distância. Para exibir um pin, geocodifique e confira a entrada física, valide funcionamento e substitua o status por validado (sem inferir cobertura). A categoria `diagnostico` foi adicionada; administrativo e a classificar são internos. Os dados originais de categoria, endereço, fontes, divergências e status ficam no catálogo e no arquivo `docs/CATALOGO_V3_ORIGINAL.json`.

`cidade_id` com prefixo `loc_` é provisório e NÃO é código IBGE. A lista funciona sem centro cartográfico; preencher o código IBGE e o centro real posteriormente. Cidades sem centro não movem o mapa automaticamente.

Os seis produtos da Linha Metais são rótulos comerciais do guia de outubro de 2026, sem registro ANS individual confirmado. As 5.838 relações são vinculadas à fonte documental, não prova de cobertura atual. Matrizes contraditórias não foram convertidas em relações positivas. Os registros de encerramento, administrativos e restritos não aparecem na busca pública. O catálogo de origem continua disponível integralmente, incluindo os registros excluídos da consulta pública. Os registros não assistenciais e restritos ficam no painel administrativo.


## Campos derivados (V4)

Estes campos **não** fazem parte da base. A plataforma os calcula ao carregar, e o painel os remove ao exportar:

- `rede`: `propria`, `credenciada` ou `pendente` (regra no README, seção "Tipos de rede").
- `ans`: registros ANS das operadoras vinculadas, separados por `|`, extraídos de `fontes_vinculo_ans`.

## Situação da localização (`status_localizacao`)

| Valor | Vira marcador? |
|---|---|
| `documentada_ans_cnes`, `documentada_cnes`, `documentada_operadora` | Sim (coordenada cadastral) |
| `geocodificada_revisada` | Sim, marcada como aproximada (aprovada na ferramenta de geocodificação) |
| `coordenada_manual_revisada` | Sim (informada no painel com fonte) |
| `candidata_cnes` | Só no modo "Conferir filiais" (`?candidatas=1`) |
| `sem_correspondencia_segura`, `endereco_cnes_sem_coordenada_plausivel` | Não; aparece só na lista |

A geocodificação grava também `metodo_localizacao`, `fonte_localizacao`, `data_localizacao`, `precisao_localizacao` e `nota_localizacao`.

## Índice leve (`data/indice.json`)

Formato colunar: `{ versao_dados, gerado_em, campos: [...], linhas: [[...], ...] }`. Precisa ter a mesma `versao_dados` do `manifest.json`. Gere com o painel (pacote .zip) ou com `node tools/gerar-indice.js`.
