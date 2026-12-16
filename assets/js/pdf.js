/* França Maps — exportação em PDF (ficha da unidade e rede da cidade)
 * Usa jsPDF + AutoTable (cópias locais em assets/vendor), carregados só na primeira exportação.
 * Todo o conteúdo vem do objeto montado pela aplicação a partir da base; nada é inferido aqui.
 */
(function (global) {
  'use strict';
  const NAVY = [8, 29, 54], ORANGE = [249, 115, 22], INK = [8, 29, 54], MUTED = [90, 107, 130], LINE = [227, 233, 241], MIST = [241, 245, 249];
  let carregado = null, logo = null;

  function script(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Falha ao carregar ' + src)); document.head.append(s); });
  }
  function carregar() {
    if (!carregado) carregado = script('assets/vendor/jspdf.umd.min.js').then(() => script('assets/vendor/jspdf.plugin.autotable.min.js'));
    return carregado;
  }
  async function logoPNG() {
    if (logo) return logo;
    try {
      const svg = await (await fetch('assets/img/logo-mark.svg')).text();
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const img = new Image();
      await new Promise((r, j) => { img.onload = r; img.onerror = j; img.src = url; });
      const c = document.createElement('canvas'); c.width = c.height = 256;
      c.getContext('2d').drawImage(img, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      logo = c.toDataURL('image/png');
    } catch (_) { logo = null; }
    return logo;
  }
  const hex = (h) => { const m = String(h || '#081D36').replace('#', ''); return [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16)); };
  /* Fontes padrão do PDF usam a codificação WinAnsi: troca o que ela não representa. */
  const T = (s) => String(s ?? '').normalize('NFC').replace(/[→←]/g, '-').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF–—‘’“”•]/g, '');
  const agora = () => new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const arquivo = (s) => T(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, ' ');

  function cabecalho(doc, titulo, sub) {
    const W = doc.internal.pageSize.getWidth();
    doc.setFillColor(...NAVY); doc.rect(0, 0, W, 24, 'F');
    doc.setFillColor(...ORANGE); doc.rect(0, 24, W, 1.2, 'F');
    if (logo) doc.addImage(logo, 'PNG', 12, 5, 14, 14);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(255, 255, 255);
    doc.text('França', 30, 12);
    doc.setTextColor(...ORANGE); doc.text('Maps', 30 + doc.getTextWidth('França '), 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(183, 197, 216);
    doc.text(T('Corretora e Assessoria França · uso interno comercial'), 30, 17.5);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(255, 255, 255);
    doc.text(T(titulo), W - 12, 11.5, { align: 'right' });
    if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(183, 197, 216); doc.text(T(sub), W - 12, 17, { align: 'right' }); }
  }
  function rodapes(doc, info) {
    const n = doc.internal.getNumberOfPages();
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(12, H - 13, W - 12, H - 13);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
      doc.text(T(info), 12, H - 8.5);
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK);
      doc.text(`Página ${i} de ${n}`, W - 12, H - 8.5, { align: 'right' });
    }
  }
  function caixaAviso(doc, y, texto) {
    const W = doc.internal.pageSize.getWidth();
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    const linhas = doc.splitTextToSize(T(texto), W - 24 - 10);
    const h = linhas.length * 3.6 + 6;
    doc.setFillColor(255, 241, 230); doc.setDrawColor(253, 200, 160); doc.roundedRect(12, y, W - 24, h, 2, 2, 'FD');
    doc.setTextColor(...INK); doc.text(linhas, 17, y + 5);
    return y + h + 4;
  }
  const abrevTipos = (t) => String(t || '—').replace(/Vínculo hospitalar ANS/g, 'Hosp.').replace(/Urgência\/emergência registrada na ANS/g, 'U/E').replace(/Hospital eletivo/g, 'Eletivo').replace(/Pronto-socorro/g, 'PS');
  const rodapeInfo = (ctx) => `Base ${ctx.base.versao} · atualizada em ${ctx.base.data} · gerado em ${agora()} · informações sujeitas a confirmação`;

  /* ---------- ficha individual ---------- */
  async function unidade(f, ctx) {
    await carregar(); await logoPNG();
    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    cabecalho(doc, 'Ficha da unidade', `${f.cidade} – ${f.uf}`);
    let y = 34;
    // categoria
    const cor = hex(f.cor);
    doc.setFillColor(...cor); doc.roundedRect(12, y - 4, doc.getTextWidth(T(f.categoria)) * 1.25 + 8, 6.5, 3, 3, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255, 255, 255); doc.text(T(f.categoria), 16, y);
    y += 9;
    doc.setFontSize(18); doc.setTextColor(...INK);
    const nome = doc.splitTextToSize(T(f.nome), W - 24);
    doc.text(nome, 12, y); y += nome.length * 7 + 1;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
    doc.text(T(`Rede: ${f.rede.rotulo} · ${f.rede.status}`), 12, y); y += 7;

    if (f.foto) { try { const resp=await fetch(f.foto); if(resp.ok){const bytes=new Uint8Array(await resp.arrayBuffer());const prop=doc.getImageProperties(bytes);const k=Math.min(64/prop.width,42/prop.height);doc.addImage(bytes,'JPEG',12,y,prop.width*k,prop.height*k);y+=prop.height*k+4;doc.setFontSize(7);doc.setTextColor(...MUTED);const credit=doc.splitTextToSize(T('Foto: '+f.fotoCredito),W-24);doc.text(credit,12,y);y+=credit.length*3.2+4;} } catch(_){} }
    const campos = [
      ['Endereço completo', f.endereco || 'Não informado na base'],
      ['Telefone', f.telefone || 'Não informado na base'],
      ['Horário de funcionamento', f.horario || 'Não informado na base'],
      ['Especialidades', f.especialidades.length ? f.especialidades.join(', ') : 'Não informado na base'],
      ['Serviços', f.servicos.length ? f.servicos.join(', ') : 'Não informado na base'],
      ['Rede', `${f.rede.rotulo} (${f.rede.status}). ${f.rede.base}`],
      ['Localização', f.localizacao],
      ['CNES', f.cnes || 'Não informado na base']
    ];
    doc.autoTable({
      startY: y, margin: { left: 12, right: 12, top: 34, bottom: 17 }, rowPageBreak:'avoid', theme: 'plain',
      body: campos.map(([k, v]) => [T(k), T(v)]),
      styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.2 } },
      columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold', textColor: MUTED }, 1: {} },
      didParseCell: (d) => { if (d.column.index === 1 && /^Não informado/.test(d.cell.raw)) d.cell.styles.textColor = [148, 163, 184]; }
    });
    y = doc.lastAutoTable.finalY + 6;
    if (f.rota) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...ORANGE);
      doc.textWithLink('Abrir rota no Google Maps', 12, y, { url: f.rota });
      const wl = doc.getTextWidth('Abrir rota no Google Maps');
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...MUTED); doc.text(T(`coordenada ${f.coord}`), 12 + wl + 4, y);
      y += 8;
    }

    const secao = (t, y0) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...INK); doc.text(T(t), 12, y0); doc.setFillColor(...ORANGE); doc.rect(12, y0 + 1.6, 12, 0.8, 'F'); return y0 + 6; };
    y = secao('Planos atendidos (vínculo por produto ANS ou guia documental)', y);
    if (f.planos.length) {
      const nAns = f.planos.filter((p) => p.cls === 'reg-ans').length, nGuia = f.planos.filter((p) => p.cls === 'doc').length;
      const nUrg = f.planos.filter((p) => p.cls === 'reg-ans' && /urg/i.test(p.tipos)).length;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
      const resumo = doc.splitTextToSize(T(`${f.planos.length} plano(s): ${nAns} com vínculo por produto na ANS${nAns ? ` (${nUrg} com urgência/emergência registrada)` : ''}; ${nGuia} documentado(s) no guia. Nenhum item representa cobertura confirmada. Legenda: Hosp. = vínculo hospitalar na ANS; U/E = urgência e emergência registradas na ANS; Produto ANS = vínculo cadastral por registro do produto, a conferir; Guia = guia documental, a confirmar.${f.planos.some((p) => p.filtrado) ? ' Planos do filtro aplicado aparecem primeiro, marcados com *.' : ''}`), W - 24);
      doc.text(resumo, 12, y + 1); y += resumo.length * 3.8 + 2;
      doc.autoTable({
        startY: y, margin: { left: 12, right: 12, top: 34, bottom: 17 }, rowPageBreak: 'avoid',
        head: [['Plano', 'Registro ANS', 'Contratação', 'Abrangência', 'Vínculo', 'Fonte']],
        body: f.planos.map((p) => [T((p.filtrado ? '* ' : '') + p.nome), T(p.registro || '—'), T(p.contratacao || '—'), T(p.abrangencia || '—'), T(abrevTipos(p.tipos)), T(p.cls === 'reg-ans' ? 'Produto ANS' : p.cls === 'reg' ? 'Confirmada' : 'Guia')]),
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', fontSize: 7.5, cellPadding: 1.6 },
        styles: { fontSize: 7, cellPadding: 1.3, textColor: INK, lineColor: LINE, lineWidth: 0.15, overflow: 'linebreak' },
        columnStyles: { 0: { cellWidth: 66, fontStyle: 'bold' }, 1: { cellWidth: 19 }, 2: { cellWidth: 29 }, 3: { cellWidth: 27 }, 4: { cellWidth: 'auto' }, 5: { cellWidth: 17 } },
        alternateRowStyles: { fillColor: MIST }
      });
      y = doc.lastAutoTable.finalY + 3;
      if (f.planosObs) { doc.setFontSize(7.5); doc.setTextColor(...MUTED); const l = doc.splitTextToSize(T('Observação do guia: ' + f.planosObs), W - 24); doc.text(l, 12, y + 2); y += l.length * 3.3 + 4; }
    } else {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED);
      const l = doc.splitTextToSize(T('Nenhum plano documentado para esta unidade na base. O vínculo genérico com a operadora não comprova cobertura de plano.'), W - 24);
      doc.text(l, 12, y + 1); y += l.length * 4 + 4;
    }

    if (f.ans.length) {
      y = secao('Vínculo registrado na ANS', y + 4);
      doc.autoTable({
        startY: y, margin: { left: 12, right: 12, top: 34, bottom: 17 }, rowPageBreak:'avoid',
        head: [['Operadora', 'Registro ANS', 'Tipo de prestador', 'Contrato', 'Competência']],
        body: f.ans.map((v) => [T(v.operadora), T(v.registro), T(v.tipo), T(v.contrato), T(v.competencia)]),
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
        styles: { fontSize: 8.5, cellPadding: 2, textColor: INK, lineColor: LINE, lineWidth: 0.2 },
        alternateRowStyles: { fillColor: MIST }
      });
      y = doc.lastAutoTable.finalY + 4;
    }
    if (y > 250) { doc.addPage(); cabecalho(doc, 'Ficha da unidade', `${f.cidade} – ${f.uf}`); y = 34; }
    y = caixaAviso(doc, y + 2, 'Como ler esta ficha: "Registrado na ANS" indica que a operadora informou o vínculo com o estabelecimento no cadastro da ANS; isso não confirma a cobertura de um plano específico. "Vínculo por produto ANS" indica registro ativo do produto ligado à unidade, não garantia de serviço. "Documentado no guia" indica registro no guia, com atualidade a confirmar. Confirme cobertura e funcionamento com a operadora antes de orientar o cliente.');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
    const fontes = doc.splitTextToSize(T('Fontes: ' + (f.fontes || 'não informadas')), W - 24);
    doc.text(fontes, 12, y + 1);
    for(let i=2;i<=doc.internal.getNumberOfPages();i++){doc.setPage(i);cabecalho(doc,'Ficha da unidade',`${f.cidade} – ${f.uf}`);}
    rodapes(doc, rodapeInfo(ctx));
    doc.save(`Franca Maps - ${arquivo(f.nome).slice(0, 60)} - ${arquivo(f.cidade)} ${f.uf}.pdf`);
  }

  /* ---------- rede da cidade ---------- */
  async function rede(r, ctx, progresso = () => {}) {
    await carregar(); await logoPNG();
    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const sub = `${r.cidade} – ${r.uf}`;
    cabecalho(doc, 'Rede de atendimento', sub);
    let y = 37;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...INK);
    doc.text(T(`Rede de atendimento em ${r.cidade}`), 12, y);
    y += 7;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
    const filt = doc.splitTextToSize(T(`${r.uf} · Filtros: ${r.filtros}`), W - 24);
    doc.text(filt, 12, y); y += filt.length * 4.4 + 3;

    // resumo por categoria
    let x = 12;
    doc.setFontSize(9);
    r.grupos.forEach((g) => {
      const t = T(`${g.nome}: ${g.itens.length}`);
      const w = doc.getTextWidth(t) + 11;
      if (x + w > W - 12) { x = 12; y += 9; }
      doc.setFillColor(...MIST); doc.roundedRect(x, y - 4.5, w, 7, 3.5, 3.5, 'F');
      doc.setFillColor(...hex(g.cor)); doc.circle(x + 4, y - 1, 1.6, 'F');
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...INK); doc.text(t, x + 7, y + 0.2);
      x += w + 3;
    });
    y += 8;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...INK);
    doc.text(T(`Total: ${r.total} unidade(s)`), 12, y); y += 5;
    y = caixaAviso(doc, y, `Situação dos dados: "Registrado na ANS" = vínculo da operadora com o estabelecimento no cadastro da ANS; não confirma cobertura de plano. "Vínculo por produto ANS" = vínculo cadastral por registro de plano; "Documentado no guia" = plano listado em guia, atualidade a confirmar. "Pendente" = sem confirmação. ${r.confirmadas ? '' : 'Nenhuma cobertura por plano está confirmada nesta base. '}Confirme com a operadora antes de orientar o cliente.`);

    let i = 0;
    for (const g of r.grupos) {
      if (y > 255) { doc.addPage(); cabecalho(doc, 'Rede de atendimento', sub); y = 34; }
      doc.setFillColor(...hex(g.cor)); doc.roundedRect(12, y, W - 24, 8, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(255, 255, 255);
      doc.text(T(`${g.nome} · ${g.itens.length}`), 16, y + 5.5);
      y += 9.5;
      doc.autoTable({
        startY: y, margin: { left: 12, right: 12, top: 32, bottom: 18 },
        head: [['#', 'Estabelecimento', 'Endereço', 'Telefone', 'Rede', 'Planos documentados']],
        body: g.itens.map((f) => { i++; return [String(i), T(f.nome + (f.cnes ? `\nCNES ${f.cnes}` : '')), T(f.endereco || 'Não informado'), T(f.telefone || '—'), T(`${f.rede.rotulo}\n${f.rede.status}`), T(f.planosCurto || 'Nenhum documentado')]; }),
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', fontSize: 7.5, cellPadding: 1.8 },
        styles: { font: 'helvetica', fontSize: 7.3, cellPadding: 1.6, textColor: INK, lineColor: LINE, lineWidth: 0.15, valign: 'top', overflow: 'linebreak' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: { 0: { cellWidth: 8, textColor: MUTED }, 1: { cellWidth: 44, fontStyle: 'bold' }, 2: { cellWidth: 56 }, 3: { cellWidth: 23 }, 4: { cellWidth: 27 }, 5: { cellWidth: 'auto' } },
        didParseCell: (d) => { if (d.section === 'body' && d.column.index === 5 && d.cell.raw === 'Nenhum documentado') d.cell.styles.textColor = [148, 163, 184]; },
        willDrawPage: (d) => { if (d.pageNumber > 1 || doc.internal.getCurrentPageInfo().pageNumber > 1) cabecalho(doc, 'Rede de atendimento', sub); }
      });
      y = doc.lastAutoTable.finalY + 7;
      progresso(i / r.total);
      await new Promise((res) => setTimeout(res, 0));
    }
    rodapes(doc, rodapeInfo(ctx));
    doc.save(`Franca Maps - Rede ${arquivo(r.cidade)} ${r.uf} - ${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  global.FMPdf = { unidade, rede, carregar };
})(window);
