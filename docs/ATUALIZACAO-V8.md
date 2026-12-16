# França Maps V8 — atualização documental
**Data da consolidação:** 15/12/2026. Base de partida: V7 Com Fotos disponível no ChatGPT; a V7 Revisada do Claude não estava disponível para incorporação direta.

## Entrega
- 15.656 registros no catálogo completo; 14.349 visíveis; 13.821 com localização admitida no mapa.
- 1.646 registros classificados como hospitais e 1.530 unidades vinculadas a registros específicos de produtos da ANS.
- 4.003 registros ativos de produto (não representam necessariamente oferta comercial vigente); 192.310 pares únicos de estabelecimento + registro de produto, nos 26 estados e Distrito Federal. A base também mantém 5.718 relações legadas do guia.
- 13.733 registros com horário/turno cadastral informado; 10.728 com serviços cadastrados no CNES. Horário de turno não é agenda exata.
- 66 registros duplicados por CNES, município e categoria foram consolidados e preservados ocultos no histórico.
- 123 de 1.646 hospitais com foto; 1.523 continuam sem imagem confirmada. Não foram usadas fotos genéricas de hospitais.
- Goiânia e Aparecida: 104 unidades visíveis na consulta conjunta, incluindo 23 registros classificados como hospitais (21 localizados). Os municípios de origem permanecem separados nos dados.

## Fontes e metodologia
1. [ANS — produtos e prestadores hospitalares](https://dadosabertos.ans.gov.br/FTP/PDA/produtos_e_prestadores_hospitalares/), arquivo nacional publicado em novembro de 2026, filtrado pelos registros 359017, 368253, 348520, 350249, 340782, 392804, produto ATIVO e sem término de vínculo informado. O estabelecimento foi confrontado com CNES ativo e município; registros divergentes foram descartados.
2. [ANS — características dos produtos](https://dadosabertos.ans.gov.br/FTP/PDA/caracteristicas_produtos_saude_suplementar-008/), cadastro consultado em 15/12/2026. Modalidade, segmentação, abrangência e acomodação são campos cadastrais. A modalidade empresarial não permite inferir automaticamente Super Simples versus PME; o registro ANS do produto comercial deve ser conferido na proposta/guia da operadora.
3. [CNES — estabelecimentos](https://dadosabertos.saude.gov.br/dataset/cnes-cadastro-nacional-de-estabelecimentos-de-saude/resource/cd884664-b378-4c6c-854b-6a08faa25d19), arquivo publicado em dezembro de 2026; cruzamento por código e município, ou nome exato com corroboração. Não se usou centro da cidade como localização de unidade.
4. [CNES — serviços especializados](https://dadosabertos.saude.gov.br/dataset/cnes_servicos_especializados/resource/ec4f808e-6c8f-4092-9f0c-0cb2412d306e), competência julho/2026, registros não SUS. Serviços cadastrados não significam que sejam cobertos por todos os planos.
5. Book Hapvida Rede Própria e Integrada (1º trimestre/2025), fornecido à França: somente coincidências de nome, município e endereço; planilhas regionais MS para especialidades. Fotos com fonte por página ou licença Wikimedia Commons. As fontes institucionais têm titulares de direitos: confirmar autorização antes de divulgação externa.
6. Verificações pontuais oficiais e fontes locais para as unidades de Goiânia, Aparecida e Quirinópolis. Cada registro enriquecido retém sua proveniência.

## Interpretação
**Vínculo ANS por produto não é confirmação operacional em tempo real.** A ANS informa a rede hospitalar declarada. Confirmar contrato, cobertura, agenda, atendimento e eventual alteração de rede no portal oficial. Não inferir pronto-socorro quando o campo específico não é positivo. O vínculo genérico ANS com a operadora e registros do guia antigo não são prova de cobertura por produto. Para clínicas, laboratórios e diagnóstico, a relação com cada plano ainda precisa de documento específico.

## Pendências
- 528 unidades sem localização segura; 421 sem endereço; 2.125 sem telefone.
- 1.523 hospitais sem foto identificada.
- Cobertura operacional, especialidades por produto e nomenclatura comercial PF/SS/PME devem ser verificadas nos documentos de cada plano.
- AUDITORIA-V8.json: totais; PENDENCIAS-V8.csv: registros visíveis e campos pendentes; HOSPITAIS-PENDENTES-FOTOS-V8.csv: fila de fotos; PRODUTOS-ANS-V8.csv: registros por modalidade; DUPLICATAS-V8.csv: trilha de consolidação.
- Mantido o design, filtros, PDF e uso interno. O índice compacto de coberturas evita transferência de arquivos JSON repetitivos; recomende gzip/Brotli na hospedagem.
- Teste visual com mapa de ruas e responsividade deve ser realizado na hospedagem/Claude, pois navegador de renderização não esteve disponível neste ambiente.

## Revisão de integração (15/12/2026)
Base, índices e fotos da V8 mantidos sem alteração. Ajustes somente na plataforma:

**Velocidade**
- Filtro por operadora: de ~5,6 s para ~0,05 s. Com 4.009 produtos, o filtro testava plano a plano em cada unidade. Agora as unidades de cada seleção são calculadas uma vez e reaproveitadas.
- Carga inicial: o índice compacto de coberturas já sai no formato final (sem normalizar 198 mil linhas de novo). Medição local: de 1,9 s para ~1,3–1,5 s.

**Precisão**
- Coordenadas cadastrais distantes demais do município informado não viram marcador. O limite é calculado por município: 3 × o percentil 75 das distâncias dos seus pontos até o centro de referência, entre 25 e 40 km (40 km com menos de 8 pontos). São 269 registros (ex.: unidades de Goiânia a ~100 km; Hospital Santa Lucinda, de Sorocaba, com coordenada em Itu). A base não foi alterada. Esses registros continuam na lista e na ficha, com o aviso, e entram na fila da geocodificação do painel como "Coordenada cadastral fora do município". Coordenadas revisadas no painel não passam por essa verificação.
- Pontos no mapa: 13.552 (dos 13.821 com coordenada admitida).

**Interface e PDF**
- Ficha: seção "Planos atendidos · vínculo por produto ANS ou guia". A lista de serviços do CNES mostra 6 itens e um "Ver todos".
- Ao aplicar filtros com a cidade escolhida, o mapa se reenquadra se nenhum resultado estiver visível.
- PDF da unidade: tabela de planos compacta (registro ANS, contratação, abrangência, vínculo e fonte), com resumo das contagens e legenda. Os planos do filtro aplicado aparecem primeiro, marcados com *. Hospital com 462 planos: de 24 para 13 páginas.

**Testes** (computador 1440×900 e celular 390×844): carga, Goiânia + Aparecida (104 unidades, 23 hospitais), ficha com 462 planos e foto, PDF da unidade, busca de plano por número ANS, filtro de plano (8 unidades), PDF da cidade com e sem filtro, comparação de dois produtos ANS, Itu sem hospital com "Ver a opção mais próxima" e geocodificação no painel (797 pendentes). Nenhum erro de JavaScript.
