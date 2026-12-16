# França Maps V9 — versão de uso interno
Consolidação: 15/12/2026. Base de partida: França Maps V8 Final, recebido do Claude. Design, desempenho, cobertura, PDFs e painel administrativo mantidos. As 198.028 relações da V8 não foram alteradas.
## Resultados
- 14.349 unidades visíveis, 13.659 com ponto aceito; 27 UFs.
- 284 coordenadas alteradas e admitidas; 6 endereços preenchidos.
- 134 hospitais com foto, 11 novas imagens Wikimedia Commons, créditos e licença por arquivo.
- 690 unidades sem marcador; 189 pontos cadastrais fora da malha municipal, mantidos no catálogo com alerta; 415 sem endereço. 1512 hospitais sem foto identificada.
- A consulta Goiânia + Aparecida continua uma região comercial única, sem trocar o município real.
## Fontes, critérios e limites
1. [Geobr / IPEA — malha municipal IBGE 2025 simplificada](https://github.com/ipea/geobr_prep_data/releases/download/v2.0.0/municipalities_2025_simplified.parquet) comparada com cada posição. Malha simplificada é referência geográfica, não prova da entrada do imóvel. Para municípios sem malha, permanece a regra conservadora da V8.
2. [Geobr — estabelecimentos de saúde CNES 202604](https://github.com/ipea/geobr_prep_data/releases/download/v2.0.0/healthfacilities_202604.parquet) com CNES, endereço e precisão geocodebr. Aceitamos cruzamento de identidade e município, localização por número, ou CNES documentado; número aproximado apenas com desvio cadastral pequeno e indicação expressa. Não utilizamos centro de CEP, rua ou município como endereço de unidade. Pontos mantidos ou ocultos conforme a malha. Campo coordenada_anterior_v9 guarda o dado anterior nos registros corrigidos.
3. [OpenStreetMap](https://www.openstreetmap.org/copyright): consultas pontuais Nominatim, extrato Geofabrik e verificação por nome, CNES e endereço no mesmo município. Pontos podem representar o centro do imóvel.
4. Verificações pontuais de sites oficiais (Hapvida, hospitais) e mapas corroborados. O CNES da Clínica Setor dos Funcionários informa 08h–18h de segunda a sexta; a página Hapvida informa coordenada e telefone. Confirmar agenda.
5. Fotos Wikimedia Commons: autoria, licença e página de origem no registro; nenhuma foto genérica. Não presumir autorização para divulgação externa de imagens antigas de operadoras/hospitais.
6. Cobertura por produto: os vínculos ANS são declarações cadastrais, não garantia contratual ou operacional. As clínicas não hospitalares frequentemente têm vínculo com operadora sem identificação de plano.
## Integração Cotador França
O arquivo data/catalogo-comercial.json importa os 410 itens do catálogo fornecido. Apenas 2 itens ativos têm registro ANS que corresponde inequivocamente à base; 406 ativos não têm código, e 2 estão inativos. Nenhuma cobertura foi inventada.
Links suportados:
- ?uf=GO&cidade=5208707
- ?uf=SP&cidade=São%20José%20dos%20Campos&ans=503967253
- ?sku=HAP-DIR-SUPE-PME-872DA-SP-SAOB0B
- ?sku=HAP-DIR-SUPE-PME-75F1A-SP-AME230
Se o SKU ou código está pendente, o sistema avisa que a lista da cidade não é rede desse plano. O catálogo aparece ao digitar nome comercial no filtro. Para o Cotador chamar o mapa, só precisa adicionar um link com o SKU ou registro ANS no código do Cotador (a integração do outro lado não foi implantada nesta entrega).
## Uso
Publique a pasta franca-maps integralmente em hospedagem estática, com HTTPS, gzip/Brotli para JSON, e autenticação de acesso da hospedagem, especialmente admin.html. Não abra index.html por file://; use um servidor HTTP. Não publique os arquivos internos em área pública sem aprovação da França.
Para consultar unidades sem ponto, use a ficha ou a pesquisa de endereço. O painel conserva geocodificação com revisão humana. O catálogo e as filas de pendência ficam em docs/.

### Testes de entrega
Verificação estrutural: zero erros; 528 avisos de dados incompletos, preservados para revisão. Chrome desktop e mobile: ficha por link direto, PDF da unidade, seleção por SKU identificado, aviso por SKU não identificado e região Goiânia/Aparecida. Nenhuma exceção JavaScript observada. O mapa de ruas externo foi substituído por um fundo de teste somente no navegador de testes devido à indisponibilidade do serviço neste ambiente; a configuração original MapLibre/OpenFreeMap permanece na entrega.

## Revisão Claude (16/12/2026) — versão de dados 9.0.1
A base da V9 foi mantida, com uma exceção. Seis registros que a V8 marcou como **ambíguos** receberam uma filial escolhida automaticamente. Eles voltaram ao estado da V8, sem ponto no mapa, e esperam a escolha da filial no painel:
- LABORATORIO VILA RICA (Ipatinga): 6 filiais candidatas.
- DLC DIAGNOSTICOS (Rio de Janeiro): 2 filiais.
- LABORMED LABORATORIOS MEDICOS (Nova Iguaçu): 5 filiais.
- SABIN MEDICINA DIAGNOSTICA (Florianópolis): 4 filiais. A V9 tinha atribuído um CNES (2691434) que não estava entre as candidatas.
- TECNOLAB (Bauru): 3 filiais.
- CLINICA PRISMA (São Paulo): bairro do guia diverge do cadastro.

Os registros receberam verificacao_geografica = "sem_ponto_ambiguo" e o campo nota_revisao_v9. Índices regenerados com tools/gerar-indice.js. As 198.028 relações de cobertura continuam idênticas.

Observação: o SKU HAP-DIR-SUPE-PME-75F1A-SP-AME230, citado como exemplo de pendente, tem registro ANS 508598265 no catálogo e filtra o plano normalmente. Um exemplo de SKU pendente real é HAP-DIR-ADVA-PME-D37D9-SP-CAM2A3 (Campinas), que mostra o aviso.

Testes: computador 1440×900 e celular 390×844 (Goiânia + Aparecida com 104 unidades, ficha, PDFs, filtro de plano); links por SKU identificado e pendente, SKU inexistente, ANS, ANS inexistente, cidade por nome, ficha por link e ficha fora da malha; painel de geocodificação (696 pendentes). Nenhum erro de JavaScript. Os tempos de filtro e ficha são os mesmos da V8.

## Adaptações para hospedagem (16/12/2026)
Design, dados e funções sem alteração. Ajustes exigidos pelo Cloudflare Pages, que aceita no máximo 25 MiB por arquivo:
- data/uf/SP/coberturas.json (34 MB) dividido em coberturas-1.json e coberturas-2.json. Conteúdo idêntico (74.806 relações) e manifest atualizado.
- O carregamento de fichas por UF e a exportação do painel passam a aceitar e gerar arquivos em partes (acima de 20 MiB).
- _headers e robots.txt impedem a indexação por buscadores.
O acesso dos vendedores e do painel é controlado pelo Cloudflare Access (login por e-mail), fora do código.

## Correções de endereço Goiânia (16/12/2026) — dados 9.0.2
Origem: Franca_Maps_Enderecos_A_Corrigir.csv (140 linhas) e Franca_Maps_Enderecos_Clinicas_Brasil.csv (9.538 linhas). As 9.399 linhas "MANTER_CONFERIR" coincidem com a base e não exigiram mudança. Cada item aplicado foi conferido na página oficial da Hapvida em 16/12/2026.

Aplicado (rede própria, sem criar vínculo por produto):
- PA Cora Coralina: ponto corrigido (estava a ~3,3 km).
- Clínica Setor Bueno: ponto corrigido (~1,7 km).
- Clínica Setor Oeste: reexibida, com endereço Rua 5, 75 e ponto oficial. O CNES informa Avenida A, 75, e a divergência foi registrada.
- Clínica Setor Sul, Clínica C-139: pontos ajustados (< 100 m).
- Laboratório Jardim América: categoria laboratório e ponto ajustado (~480 m).
- Clínica Nova Suíça: nº 115 conforme o portal (o CNES informa 93, divergência registrada) e ponto ajustado.
- Clínica C-147: endereço Rua C-139, 874. Ponto suspenso até validação no painel.
- Novas unidades: Clínica Avenida 85, Clínica de Cardiologia Jardim América e Clínica Rio Araguaia (sem número na página oficial).
Coordenadas substituídas ficam em coordenada_anterior_v9.

Não aplicado (sem confirmação em fonte acessível):
- Clínica Areião → Castelo Branco: comunicado de transferência não localizado. A página da Castelo Branco não tem coordenadas e informa "não faz mais parte do nosso site".
- Hapvida Diagnóstico Goiânia × registro "NOVA COLETA GOIANIA" (CNES 8618593): identidade a confirmar para evitar duplicata.
- Demais 125 linhas (REVISAR_*, INCLUSAO_CANDIDATA_*): continuam na fila de revisão, sem alteração.

## Revisão nacional das 123 unidades restantes (16/12/2026) — dados 9.0.3
Fonte: diretório oficial de unidades da Hapvida (www2.hapvida.com.br/unidades), consultado região a região, e a página de cada unidade. Decisão de cada linha em docs/REVISAO-UNIDADES-2026-12-16.csv.

Goiânia:
- Clínica Areião: oculta, por transferência dos atendimentos para a Clínica Castelo Branco (comunicado oficial).
- Clínica Castelo Branco: incluída sem marcador (a página oficial publica coordenada 0,0).
- Nova Coleta Goiânia (CNES 8618593): consolidada como Hapvida Diagnóstico Goiânia, mesmo endereço (R. C-149, 1400), com ponto oficial. Não há outro registro nesse endereço.
- Clínica C-147: ponto restaurado com a coordenada oficial.

Brasil:
- 14 unidades ocultas passaram a ser exibidas, com nome, endereço e coordenadas oficiais (Anápolis ×3, Rio Verde, Campo Grande, Olinda, Mossoró, Americana, Descalvado, Guariba, Jandira, Ribeirão Preto, São Carlos, São Paulo/Ermelino Matarazzo). As coordenadas oficiais ficam a no máximo 0,7 km do ponto CNES anterior. Americana, Descalvado e Ermelino Matarazzo mantêm o ponto do CNES, porque a página oficial não publica coordenada válida.
- 1 unidade incluída: Clínica Luís Antônio (SP).
- 26 registros ocultos eram duplicatas de unidades já exibidas e continuam ocultos, com o campo duplicado_de.
- 9 com endereço divergente do oficial continuam ocultos, com a divergência anotada. 5 já estavam corretos.
- 12 em RS/PR/RJ ficam pendentes: o diretório da Hapvida não lista essas regiões, e o Centro Clínico Gaúcho só tem endereços em material de 2018.
- 56 não aparecem no diretório oficial e ficam sem alteração.
Nenhum vínculo por produto foi criado ou removido; as 198.028 relações continuam idênticas.

## Auditoria nacional 27 UFs (16/12/2026) — dados 9.1.0
Origem: Franca_Maps_Auditoria_Enderecos_27_UFs.zip (feita sobre a V9 antiga), comparada com a base 9.0.3. Validador: diretório oficial de unidades da Hapvida, varrido nas 204 regiões (636 unidades), com endereço e coordenadas (#lat/#lng) da página de cada unidade. Decisão de cada linha em docs/AUDITORIA-27UF-APLICACAO-2026-12-16.csv.

Aplicado (IDs e as 198.028 relações de cobertura preservados; nenhum vínculo criado):
- 39 unidades próprias incluídas. Um endereço com vários serviços virou um único marcador, com os serviços listados em servicos_no_endereco.
- 25 registros corrigidos com endereço e/ou coordenada oficial. Entre eles: PA Cidade Nova (673 → 695), PA e Clínica Uruguai, PA Derby, PA Zona Norte (Natal), Nova Clínica Piedade (833 → 788). Nomes atualizados: Hospital e Maternidade Lins e Hospital Intermédica ABC. Município do Centro Médico Osasco corrigido.
- Comunicados: Clínica e Diagnóstico Uberlândia oculta (atendimentos transferidos desde 23/11/2026); notas de transferência parcial na Clínica Vasco da Gama e na Hapclínica Marco. A Clínica Garibaldi (Ribeirão Preto) já não aparecia na base.
- Arquivo 04: endereço CNES aplicado só onde o nome é exato e único (Labormed Campo Grande; Hospital Nova Reabilitação, 3 registros).

Não aplicado:
- 140 linhas não confirmadas no diretório oficial; 9 que só batem com unidades administrativas (biometria/autorização); coordenadas oficiais inválidas (Clínica Aquarela, Hapvida Diagnóstico Lomas, Clínica Teresina).
- Uberaba: Diagnóstico e Coleta Uberaba aparecem no diretório, mas há comunicado de encerramento. Continuam ocultos.
- Comunicados que não puderam ser lidos (Nova Clínica Joinville, Paes Leme/Londrina, Barro Preto e Raja Gabaglia/BH): sem alteração.
- Arquivos 05 e 06 (2.458 filiais candidatas, 358 pendentes) e 48 endereços CNES de nome apenas semelhante: não publicados, conforme a própria auditoria.
- RS, PR, RJ e redes credenciadas: sem diretório oficial atual para validar.

## 9.2.0-documental — auditoria complementar (16/12/2026)
Somente as diferenças da auditoria complementar sobre a 9.1.0; a varredura das 204 regiões não foi repetida.
- 8 unidades novas da rede própria (7 do diretório HB Saúde/Hapvida e a Clínica Rui Barbosa, João Pessoa); 4 com marcador pelo CNES, 4 sem marcador.
- Clementina/SP reexibida (diretório oficial, mesmo endereço do CNES); Mirassol e Olímpia confirmadas.
- Notas de comunicados vigentes: Anápolis, Araucária e Novo Hamburgo.
- Não aplicados: mudanças com data futura, unidades não comprovadas, candidatos CNES e endereços administrativos.
- Vínculos por plano preservados: 198.028 relações. Detalhes em AUDITORIA-COMPLEMENTAR-2026-12-16.csv.
