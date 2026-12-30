/* Relatório em PDF do Confronto Cielo × Dealer.
 * Renderizado integralmente no navegador com jsPDF e AutoTable.
 * Dados e arquivos não são enviados a serviços externos. */
(function (root) {
  'use strict';
  var PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/4.2.1/jspdf.umd.min.js';
  var TABLE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/5.0.9/jspdf.plugin.autotable.min.js';
  var loading = null;

  function addScript(url) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = function () { reject(new Error('Biblioteca de PDF indisponível. Verifique a conexão.')); };
      document.head.appendChild(script);
    });
  }
  function pdfApi() {
    return root.jspdf && root.jspdf.jsPDF;
  }
  function tableApi(doc) {
    if (root.jspdfAutoTable && typeof root.jspdfAutoTable.autoTable === 'function')
      return function (opts) { root.jspdfAutoTable.autoTable(doc, opts); };
    if (typeof doc.autoTable === 'function')
      return function (opts) { doc.autoTable(opts); };
    return null;
  }
  function ensureLibs() {
    if (pdfApi() && (root.jspdfAutoTable || root.jspdfAutoTable && root.jspdfAutoTable.autoTable)) return Promise.resolve();
    if (!loading) {
      loading = (pdfApi() ? Promise.resolve() : addScript(PDF_URL))
        .then(function () { return root.jspdfAutoTable ? null : addScript(TABLE_URL); })
        .catch(function (e) { loading = null; throw e; });
    }
    return loading;
  }
  function buildReport(args) {
    if (!args || !args.result || !args.result.summary)
      throw new Error('Execute o confronto antes de exportar.');
    var result = args.result, s = result.summary, b = s.bridge, cs = s.cieloSide;
    var jsPDF = pdfApi();
    if (!jsPDF) throw new Error('Biblioteca jsPDF não disponível.');
    var doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    var autoTable = tableApi(doc);
    if (!autoTable) throw new Error('Biblioteca de tabelas PDF não disponível.');
    var width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight();
    var left = 12, right = 12, pageBottom = height - 18, contentWidth = width - left - right;
    var NAVY = [8, 8, 71], BLUE = [46, 75, 137], GREEN = [24, 115, 80], YELLOW = [137, 96, 17];
    var DARK = [31, 43, 65], GREY = [96, 110, 131], PALE = [244, 247, 251];
    var stamp = args.generatedAt instanceof Date ? args.generatedAt : new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var stampText = pad(stamp.getDate()) + '/' + pad(stamp.getMonth() + 1) + '/' + stamp.getFullYear() +
      ' às ' + pad(stamp.getHours()) + ':' + pad(stamp.getMinutes());
    var fileStamp = stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) +
      '_' + pad(stamp.getHours()) + pad(stamp.getMinutes());
    var fmt = function (c) { return c == null ? '' : (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    var currency = function (c) { return c == null ? '' : 'R$ ' + fmt(c); };
    var dateBR = function (t) { return t == null ? '' : root.CieloDealer.util.dateBR(t); };
    var text = function (v) { return v === null || v === undefined ? '' : String(v).replace(/[–—]/g, '-'); };
    var tableY = 24;

    function spaceNeeded(needed) {
      if (tableY + needed > pageBottom) { doc.addPage(); tableY = 25; }
    }
    function section(title) {
      spaceNeeded(15);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor.apply(doc, NAVY);
      doc.text(text(title), left, tableY);
      tableY += 5;
    }
    function grid(headers, rows, overrides) {
      if (!rows || !rows.length) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor.apply(doc, GREY);
        doc.text('Nenhum registro.', left, tableY + 1);
        tableY += 8;
        return;
      }
      var config = {
        head: [headers],
        body: rows,
        startY: tableY, theme: 'grid',
        margin: { left: left, right: right, top: 24, bottom: 18 },
        styles: { font: 'helvetica', fontSize: 7.2, cellPadding: 2.0, textColor: DARK, lineColor: [226, 232, 240], lineWidth: .13, overflow: 'linebreak', valign: 'middle' },
        headStyles: { fillColor: NAVY, textColor: [255,255,255], fontStyle: 'bold', fontSize: 7.2 },
        alternateRowStyles: { fillColor: [248,250,253] },
        showHead: 'everyPage',
        rowPageBreak: 'avoid'
      };
      if (overrides) Object.keys(overrides).forEach(function (key) { config[key] = overrides[key]; });
      autoTable(config);
      tableY = (doc.lastAutoTable && doc.lastAutoTable.finalY || tableY) + 9;
    }

    // Cabeçalho do relatório, preservando a identidade visual sem copiar a tela.
    doc.setFillColor.apply(doc, NAVY);
    doc.rect(0, 0, width, 39, 'F');
    doc.setTextColor(255,255,255); doc.setFont('helvetica','bold'); doc.setFontSize(10);
    doc.text('CENTRAL FINANCEIRA', left, 11);
    doc.setFontSize(17); doc.text('Confronto Cielo x Dealer', left, 23);
    doc.setFont('helvetica','normal'); doc.setFontSize(8.5);
    doc.text('Relatório completo gerado em ' + stampText, left, 32);
    tableY = 46;
    doc.setTextColor.apply(doc, GREY); doc.setFontSize(8);
    var cFile = doc.splitTextToSize('Cielo: ' + text(args.cieloFileName || '-'), contentWidth);
    var dFile = doc.splitTextToSize('Dealer: ' + text(args.dealerFileName || '-'), contentWidth);
    doc.text(cFile, left, tableY); tableY += cFile.length * 4 + 1;
    doc.text(dFile, left, tableY); tableY += dFile.length * 4 + 2;
    doc.text('Tolerância de valor: ' + currency(s.tolerance) + ' | Critério: confrontos da Central Financeira.', left, tableY);
    tableY += 11;

    // Totais com visual limpo e valores sem porcentagens.
    spaceNeeded(31);
    var summaries = [
      { label: 'TOTAL DEALER', value: b.total.valor, color: BLUE },
      { label: 'CONCILIADO', value: b.conc.valor, color: GREEN },
      { label: 'A EXPLICAR', value: b.diff.valor, color: YELLOW }
    ];
    var cardGap = 5, cardWidth = (contentWidth - cardGap * 2) / 3;
    summaries.forEach(function (m, i) {
      var x = left + (cardWidth + cardGap) * i;
      doc.setFillColor.apply(doc, PALE); doc.roundedRect(x, tableY, cardWidth, 25, 2, 2, 'F');
      doc.setTextColor.apply(doc, GREY); doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
      doc.text(m.label, x + 4, tableY + 7);
      doc.setTextColor.apply(doc, m.color); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
      doc.text(currency(m.value), x + 4, tableY + 18);
    });
    tableY += 34;

    section('Composição da diferença');
    grid(['Situação', 'Títulos', 'Valor Dealer', 'Saldo Dealer', 'Providência'],
      b.explain.map(function (l) { return [text(l.label), String(l.count), currency(l.valor), currency(l.saldo), text(l.note || '')]; }),
      { columnStyles: { 0: {cellWidth:68}, 1: {cellWidth:22, halign:'right'}, 2: {cellWidth:35, halign:'right'}, 3: {cellWidth:35, halign:'right'}, 4: {cellWidth:contentWidth-160} } });
    spaceNeeded(10);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.2);
    var residualClosed = b.residual.valor === 0 && b.residual.saldo === 0;
    doc.setTextColor.apply(doc, residualClosed ? GREEN : [168, 54, 61]);
    doc.text('Soma das diferenças: ' + currency(b.explSum.valor) +
      '  |  Resíduo: ' + currency(b.residual.valor) +
      (residualClosed ? '  |  Explicações fecham os totais.' : '  |  Conferência necessária.'), left, tableY);
    tableY += 10;

    section('Etapas e conferências');
    grid(['Etapa', 'Informação', 'Quantidade', 'Valor'], [
      ['1 - Leitura', 'Lançamentos Cielo', String(s.step1.cieloCount), currency(s.step1.cieloGross)],
      ['1 - Leitura', 'Títulos Dealer', String(s.step1.dealerCount), currency(s.step1.dealerValor)],
      ['2 - Cessões', 'Parcelas livres Cielo', String(s.step2.livre.count), currency(s.step2.livre.gross)],
      ['2 - Cessões', 'Parcelas antecipadas Cielo', String(s.step2.cedidas.count), currency(s.step2.cedidas.gross)],
      ['2 - Cessões', 'Outros lançamentos excluídos', String(s.step2.excluidos.count), currency(s.step2.excluidos.gross)],
      ['2 - Cessões', 'URs de cessão conciliadas', s.step2.urClosed + ' / ' + s.step2.urWithCession, ''],
      ['4 - Lado Cielo', 'Somente na Cielo', String(cs.onlyCount), currency(cs.onlyGross)]
    ], { columnStyles: { 0:{cellWidth:36},1:{cellWidth:135},2:{cellWidth:40,halign:'right'},3:{halign:'right'} } });
    section('Critérios de confronto aplicados');
    grid(['Camada', 'Regra', 'Títulos', 'Valor'], s.layers.map(function (l) {
      return [String(l.n), text(l.name), String(l.count), currency(l.valor)];
    }), { columnStyles: {0:{cellWidth:25},1:{cellWidth:159},2:{cellWidth:30,halign:'right'},3:{halign:'right'}} });

    // Todas as linhas do Dealer são exportadas, mesmo com filtro ou paginação ativos na tela.
    doc.addPage(); tableY = 24;
    section('Títulos do Dealer - relação completa (' + result.dealer.rows.length + ')');
    var dealerHeaders = ['Status', 'Nº/Parcela', 'Título', 'Emissão', 'Vencimento', 'Bandeira', 'Valor', 'Saldo', 'Cielo / Autorização', 'Bruto Cielo'];
    var dealerRows = result.dealer.rows.map(function (d) {
      var ref = d.match || (d.group && d.group.rows && d.group.rows[0]) || d.splitOf || d.saleRef;
      return [
        text(d.status), text(d.numeroParcela), text(d.codigo),
        dateBR(d.emissao), dateBR(d.venc), text(d.bandeira + (d.debito ? ' (débito)' : '')),
        fmt(d.valor), fmt(d.saldo), ref ? text(ref.aut || '') : '', d.match ? fmt(d.match.gross) : ''
      ];
    });
    grid(dealerHeaders, dealerRows, {
      styles:{ font:'helvetica',fontSize:6.3,cellPadding:1.4,textColor:DARK,lineColor:[226,232,240],lineWidth:.10,overflow:'linebreak',valign:'middle' },
      headStyles:{ fillColor:NAVY,textColor:[255,255,255],fontStyle:'bold',fontSize:6.4 },
      columnStyles:{
        0:{cellWidth:50},1:{cellWidth:24},2:{cellWidth:19},3:{cellWidth:19},4:{cellWidth:19},
        5:{cellWidth:21},6:{cellWidth:24,halign:'right'},7:{cellWidth:24,halign:'right'},
        8:{cellWidth:48},9:{cellWidth:25,halign:'right'}
      }
    });

    // Exceções Cielo sem título no Dealer.
    var onlyCielo = result.sep.livre.filter(function (c) { return c.status === root.CieloDealer.STATUS.CIELO_ONLY; });
    if (onlyCielo.length) {
      spaceNeeded(15);
      section('Registros somente na Cielo (' + onlyCielo.length + ')');
      grid(['Autorização', 'Parcela', 'Venda', 'Pagamento', 'Bandeira', 'Bruto', 'Líquido', 'NSU'],
        onlyCielo.map(function (c) {
          return [text(c.aut), text(c.parcRaw), dateBR(c.saleDate), dateBR(c.payDate),
            text(c.bandeira), fmt(c.gross), fmt(c.net), text(c.nsu)];
        }), { columnStyles: {
          0:{cellWidth:42},1:{cellWidth:24},2:{cellWidth:31},3:{cellWidth:31},4:{cellWidth:30},
          5:{cellWidth:34,halign:'right'},6:{cellWidth:34,halign:'right'},7:{cellWidth:47}
        } });
    }
    spaceNeeded(13);
    doc.setFont('helvetica','italic'); doc.setFontSize(7.5); doc.setTextColor.apply(doc, GREY);
    var caution = 'Classificações automáticas são indicativos para conferência. Ausência de registro na Cielo não comprova, isoladamente, antecipação ou baixa no Dealer.';
    var cautionLines = doc.splitTextToSize(caution, contentWidth);
    doc.text(cautionLines, left, tableY);

    // Cabeçalho discreto e paginação nas páginas seguintes.
    var totalPages = doc.internal.getNumberOfPages();
    for (var page = 1; page <= totalPages; page++) {
      doc.setPage(page);
      if (page > 1) {
        doc.setFillColor.apply(doc, NAVY); doc.rect(0, 0, width, 13, 'F');
        doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(255,255,255);
        doc.text('CENTRAL FINANCEIRA  |  CONFRONTO CIELO x DEALER', left, 8.5);
      }
      doc.setDrawColor(220, 228, 238); doc.line(left, height - 13, width - right, height - 13);
      doc.setFont('helvetica','normal'); doc.setFontSize(7.5); doc.setTextColor.apply(doc, GREY);
      doc.text('Relatório gerado em ' + stampText + '  |  Valores em R$', left, height - 8.5);
      doc.text('Página ' + page + ' de ' + totalPages, width - right, height - 8.5, {align:'right'});
    }
    doc.setProperties({title:'Confronto Cielo x Dealer',subject:'Relatório de conciliação',author:'Central Financeira'});
    var filename = 'Confronto_Cielo_x_Dealer_' + fileStamp + '.pdf';
    doc.save(filename);
    return {filename:filename,pages:totalPages,titles:dealerRows.length};
  }
  root.CieloDealerPDF = {
    save: function (args) { return ensureLibs().then(function () { return buildReport(args); }); },
    _build: buildReport
  };
})(window);
