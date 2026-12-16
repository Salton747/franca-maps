# França Maps — base geográfica V4 (15/12/2026)

A plataforma preserva a interface desenvolvida por Claude. O mapa usa MapLibre e OpenFreeMap. A atualização preserva os 1.250 registros V3 e os 5.838 vínculos documentais de produto sem atribuí-los a outros estabelecimentos.

## Inventário
- Registros totais: 14608
- Registros visíveis no catálogo: 13394
- Registros visíveis com latitude/longitude: 12526, em 27 UFs e 907 localidades.
- Sem coordenadas nos registros visíveis: 868; sem endereço: 595.
- Registros visíveis vinculados à ANS: 12313.
- Filiais candidatas sem vínculo individual confirmado: 1202; 1182 com coordenadas, disponíveis apenas a partir de Conferir filiais ou ?candidatas=1.
- Endereços anteriores recuperados: 387; coordenadas dos registros anteriores: 551.

## Fontes e limites
- CNES nacional — Ministério da Saúde (registro ativo no extrato, mesmo código e município; conferência de CNPJ/nome para ANS).
- ANS — operadoras e prestadores não hospitalares, competência 202611, 27 UFs; base hospitalar RR consultada separadamente. Não foi extraída toda a base hospitalar da ANS.
- Guias de rede e páginas públicas da operadora preservados dos levantamentos V3/V4.
- IBGE — código oficial dos municípios; coordenadas de centro usadas unicamente para navegação, nunca como coordenada de unidade.
- Os vínculos ANS de operadora não comprovam cobertura de um produto ou serviço hospitalar em particular. A categoria vem do estabelecimento no CNES, não da cobertura.
- Coordenadas são cadastrais; não validadas por visita física. Registros divergentes, sem endereço/latitude/longitude ou com múltiplas filiais não recebem coordenadas inventadas. A base não é garantia de rede integral, funcionamento, disponibilidade ou cobertura atual.
- Candidatas são ocultas no mapa normal; o modo Conferir filiais identifica explicitamente unidades a confirmar.
- A planilha de pendências separa registros visíveis sem endereço ou sem coordenadas.

## Publicação
Descompacte e hospede todos os arquivos em hospedagem estática HTTPS. Abra index.html via servidor HTTP(S). A pasta data/ contém toda a base, sem dependência do JSON de importação. Proteja admin.html na hospedagem e configure WhatsApp em data/config.json. Não publique a pasta demo se não quiser dados fictícios. A consulta oficial de cobertura continua necessária.

## Fontes
- https://dadosabertos.saude.gov.br/dataset/cnes-cadastro-nacional-de-estabelecimentos-de-saude/resource/cd884664-b378-4c6c-854b-6a08faa25d19
- https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/CNES/cnes_estabelecimentos_json.zip
- https://servicodados.ibge.gov.br/api/v1/localidades/municipios
- https://www.centralmedicos.com.br/plano-de-saude/hapvida-notredame/rr/boa-vista
- https://dadosabertos.ans.gov.br/FTP/PDA/operadoras_e_prestadores_nao_hospitalares/
- https://dadosabertos.ans.gov.br/FTP/PDA/operadoras_e_prestadores_hospitalares/
