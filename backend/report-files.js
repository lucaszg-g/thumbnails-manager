import { zipSync, strToU8 } from 'fflate';
import { jsPDF } from 'jspdf';
import { esc, money } from '../src/ui.js';
import { monthLabel, periodLabel } from '../src/report-data.js';

const currency = (v) => money(v, 'BRL').replace(/\s/g, ' ');
const number = new Intl.NumberFormat('pt-BR');
const pct = (v) => (v === null ? '-' : v + '%');
const delta = (current, previous) => {
  if (current === previous) return 'Estável';
  if (!previous) return 'Base anterior zerada';
  return ((current - previous) / Math.abs(previous)).toLocaleString('pt-BR', {
    style: 'percent',
    signDisplay: 'always',
    maximumFractionDigits: 1,
  });
};
const labels = [
  'Ganhos gerados (BRL)',
  'Recebimentos (BRL)',
  'A receber (BRL)',
  'Projetos',
  'Produzidas',
  'Cadastradas',
  'No prazo (%)',
  'Com prazo',
  'Atrasadas',
];
const values = (m) => [
  m.earned,
  m.received,
  m.outstanding,
  m.projects,
  m.thumbnails,
  m.opened,
  m.onTime,
  m.dated,
  m.late,
];

export function executiveSummary(report) {
  const m = report.current;
  return [
    'Ganhos gerados: ' + currency(m.earned),
    'Recebimentos: ' + currency(m.received),
    'Saldo a receber: ' + currency(m.outstanding),
    'Projetos concluídos: ' + number.format(m.projects),
    'Thumbs produzidas: ' + number.format(m.thumbnails),
    'Entregas no prazo: ' + (m.onTime === null ? 'sem base' : pct(m.onTime)),
  ].join('\n');
}

export function pdfReport(bundle) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const { month, year, rate, name } = bundle;
  doc.setProperties({
    title: 'Thumbs Studio | Relatório gerencial | ' + bundle.period,
    author: 'Thumbs Studio',
  });
  const ink = '#19233D',
    muted = '#505D75',
    light = '#F1F3FA',
    border = '#DDE3EE',
    purple = '#5039B2',
    prior = '#8392AC',
    green = '#007A72';
  const left = 16,
    width = 178;
  let y = 0;
  let first = true;
  const type = (size, color = ink, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
  };
  const text = (value, x, at, size, color, bold, options) => {
    type(size, color, bold);
    doc.text(String(value), x, at, options);
  };
  const box = (x, at, w, h, color, radius = 3) => {
    doc.setFillColor(color);
    doc.roundedRect(x, at, w, h, radius, radius, 'F');
  };
  const paragraph = (copy, size = 9, color = muted) => {
    type(size, color);
    const lines = doc.splitTextToSize(copy, width);
    doc.text(lines, left, y);
    y += lines.length * 4.2 + 3;
  };
  const page = (section, subtitle) => {
    if (!first) doc.addPage();
    first = false;
    doc.setFillColor(ink);
    doc.rect(0, 0, 210, 39, 'F');
    doc.setFillColor('#B5A6FB');
    doc.rect(0, 39, 210, 1.2, 'F');
    text('THUMBS STUDIO', left, 11, 9, '#D4C9FD', true);
    text(section, left, 23, 22, '#FFFFFF', true);
    text(subtitle.slice(0, 105), left, 32, 10, '#E0E5F1');
    y = 50;
  };
  const title = (label) => {
    text(label, left, y, 13, ink, true);
    y += 7;
  };
  const metrics = (report) => {
    const m = report.current;
    const cards = [
      ['Ganhos gerados', currency(m.earned), delta(m.earned, report.previous.earned)],
      ['Recebimentos', currency(m.received), delta(m.received, report.previous.received)],
      ['Saldo a receber', currency(m.outstanding), 'Entregas do período'],
      [
        'Thumbs produzidas',
        number.format(m.thumbnails),
        delta(m.thumbnails, report.previous.thumbnails),
      ],
      [
        'Projetos concluídos',
        number.format(m.projects),
        delta(m.projects, report.previous.projects),
      ],
      [
        'Entregas no prazo',
        pct(m.onTime),
        m.dated
          ? number.format(m.dated - m.late) + ' de ' + number.format(m.dated) + ' com prazo'
          : 'Sem dados de prazo',
      ],
    ];
    for (const [index, [label, value, note]] of cards.entries()) {
      const w = (width - 8) / 3,
        x = left + (index % 3) * (w + 4),
        row = y + Math.floor(index / 3) * 26;
      box(x, row, w, 22, light);
      text(label, x + 4, row + 5.5, 8, muted, true);
      text(value, x + 4, row + 13.5, value.length > 16 ? 11 : 15, ink, true);
      text(note, x + 4, row + 19, 7.6, muted);
    }
    y += 56;
  };
  const chart = (rows, config) => {
    const {
      key,
      other,
      caption,
      leftLegend,
      rightLegend,
      label,
      count = false,
      sparse = false,
    } = config;
    title(caption);
    [
      [purple, leftLegend, left],
      [prior, rightLegend, left + 78],
    ].forEach(([color, legend, x]) => {
      box(x, y - 2.3, 3, 3, color, 0.45);
      text(legend, x + 5, y, 8, muted);
    });
    y += 7;
    const plotLeft = left + 23,
      plotW = width - 23,
      plotH = 31,
      plotTop = y;
    const nums = rows.flatMap((r) => [r[key], r[other]]).filter(Number.isFinite);
    const high = Math.max(0, ...nums),
      low = Math.min(0, ...nums);
    const step = Math.max(count ? 1 : 0.01, 10 ** Math.floor(Math.log10((high - low || 1) / 3)));
    const top = Math.ceil(high / step) * step || (low ? 0 : step);
    const bottom = Math.floor(low / step) * step;
    const plotY = (value) => plotTop + ((top - value) / (top - bottom)) * plotH;
    const zero = plotY(0);
    for (const value of new Set([top, Math.round((bottom + top) / 2), 0, bottom])) {
      if (value > top || value < bottom) continue;
      const yy = plotY(value);
      doc.setDrawColor(border);
      doc.setLineWidth(0.18);
      doc.line(plotLeft, yy, left + width, yy);
      text(
        count ? number.format(value) : currency(value),
        plotLeft - 2,
        yy + 0.8,
        6.7,
        muted,
        false,
        { align: 'right' },
      );
    }
    const spacing = plotW / rows.length,
      barWidth = Math.min(4.8, spacing * 0.32);
    rows.forEach((row, index) => {
      const x = plotLeft + spacing * (index + 0.5);
      [
        [row[key], x - barWidth - 0.25, purple],
        [row[other], x + 0.25, prior],
      ].forEach(([value, at, color]) => {
        if (!Number.isFinite(value) || !value) return;
        const end = plotY(value);
        doc.setFillColor(color);
        doc.rect(at, Math.min(zero, end), barWidth, Math.abs(end - zero), 'F');
      });
      if (!sparse || index % 2 === 0)
        text(label(row), x, plotTop + plotH + 4.3, 7.1, muted, false, { align: 'center' });
    });
    y += plotH + 11;
  };
  const table = (heading, columns, rows, continuation) => {
    const rowH = 5.4;
    const header = () => {
      if (heading) title(heading);
      box(left, y, width, 7, ink, 1);
      let x = left;
      columns.forEach(([label, w], i) => {
        text(label, i ? x + w - 2 : x + 2, y + 4.6, 7.4, '#FFFFFF', true, {
          align: i ? 'right' : 'left',
        });
        x += w;
      });
      y += 7;
    };
    header();
    rows.forEach((row, index) => {
      if (y + rowH > 272) {
        page(...continuation);
        header();
      }
      if (index % 2 === 0) box(left, y, width, rowH, light, 0);
      let x = left;
      row.forEach((value, i) => {
        const w = columns[i][1];
        type(8, ink, i === 0);
        const full = String(value);
        let label = full;
        while (doc.getTextWidth(label) > w - 4 && label.length > 1)
          label = full.slice(0, label.length - (label.endsWith('…') ? 2 : 1)) + '…';
        text(label, i ? x + w - 2 : x + 2, y + 3.7, 8, ink, i === 0, {
          align: i ? 'right' : 'left',
        });
        x += w;
      });
      y += rowH;
    });
    y += 6;
  };
  const forecast = (report) =>
    report.forecast === null ? 'Histórico insuficiente' : currency(report.forecast);
  const asOf = month.cutoff.split('-').reverse().join('/');
  const dateLine = name + '  |  Dados até ' + asOf;
  const context = (report) => periodLabel(report.period) + '  |  ' + name;
  const priorSummary = (report) =>
    'Base de comparação: ' +
    periodLabel(report.previousPeriod) +
    (report.isOpen ? ' (mesmo trecho do calendário)' : '') +
    ' · ' +
    currency(report.previous.earned) +
    ' gerados, ' +
    currency(report.previous.received) +
    ' recebidos e ' +
    number.format(report.previous.thumbnails) +
    ' thumbs produzidas.';
  const financialRows = (report) =>
    report.series.map((r) => ({
      ...r,
      earned: r.elapsed ? r.earned : null,
      received: r.elapsed ? r.received : null,
      thumbnails: r.elapsed ? r.thumbnails : null,
      previousEarned: r.comparable ? r.previousEarned : null,
      previousThumbnails: r.comparable ? r.previousThumbnails : null,
    }));
  const col = [
    ['Período', 22],
    ['Gerado (R$)', 26],
    ['Anterior (R$)', 27],
    ['Recebido (R$)', 27],
    ['A receber (R$)', 26],
    ['Produzidas', 18],
    ['Novas', 15],
    ['No prazo', 17],
  ];
  const evolution = (report, format) =>
    financialRows(report).map((row) => [
      format(row),
      row.elapsed ? currency(row.earned) : '-',
      row.comparable ? currency(row.previousEarned) : '-',
      row.elapsed ? currency(row.received) : '-',
      row.elapsed ? currency(row.outstanding) : '-',
      row.elapsed ? row.thumbnails : '-',
      row.elapsed ? row.opened : '-',
      pct(row.onTime),
    ]);
  const companyColumns = [
    ['Empresa', 42],
    ['Gerado (R$)', 25],
    ['Variação', 25],
    ['Recebido (R$)', 26],
    ['A receber (R$)', 24],
    ['Produzidas', 18],
    ['No prazo', 18],
  ];
  const companyRows = (report) =>
    report.comparison.map((row) => [
      row.name,
      currency(row.earned),
      row.previous.earned
        ? delta(row.earned, row.previous.earned)
        : row.earned
          ? 'Sem base'
          : 'Estável',
      currency(row.received),
      currency(row.outstanding),
      row.thumbnails,
      pct(row.onTime),
    ]);
  page('Relatório gerencial', dateLine);
  title('Resumo mensal · ' + periodLabel(month.period));
  metrics(month);
  paragraph(priorSummary(month));
  title('Resumo anual · ' + year.period);
  metrics(year);
  paragraph(priorSummary(year));
  box(left, y, width, 18, light);
  text('Previsão de ganhos', left + 4, y + 5.5, 9, green, true);
  text(
    periodLabel(month.forecastPeriod) + ' · ' + forecast(month),
    left + 4,
    y + 12.5,
    9,
    ink,
    true,
  );
  text(year.forecastPeriod + ' · ' + forecast(year), left + 105, y + 12.5, 9, ink, true);
  y += 25;
  paragraph(
    'Ganhos gerados seguem a entrega e os ajustes. Recebimentos seguem a data do pagamento. Saldo a receber se refere às entregas do próprio recorte. Os recebimentos podem incluir entregas anteriores.',
  );

  page('Desempenho anual', context(year));
  chart(financialRows(year), {
    caption: 'Ganhos gerados por mês',
    key: 'earned',
    other: 'previousEarned',
    leftLegend: year.period,
    rightLegend: year.previousPeriod,
    label: (r) => monthLabel(r.unit),
  });
  chart(financialRows(year), {
    caption: 'Thumbs produzidas por mês',
    key: 'thumbnails',
    other: 'previousThumbnails',
    leftLegend: year.period,
    rightLegend: year.previousPeriod,
    label: (r) => monthLabel(r.unit),
    count: true,
  });
  table(
    'Indicadores por mês',
    col,
    evolution(year, (r) => monthLabel(r.unit)),
    ['Desempenho anual', context(year)],
  );

  page('Desempenho mensal', context(month));
  chart(financialRows(month), {
    caption: 'Ganhos gerados por dia',
    key: 'earned',
    other: 'previousEarned',
    leftLegend: periodLabel(month.period),
    rightLegend: periodLabel(month.previousPeriod),
    label: (r) => r.unit,
    sparse: true,
  });
  chart(financialRows(month), {
    caption: 'Ganhos e recebimentos no mês',
    key: 'earned',
    other: 'received',
    leftLegend: 'Ganhos gerados',
    rightLegend: 'Recebimentos',
    label: (r) => r.unit,
    sparse: true,
  });
  table(
    'Indicadores por dia',
    col,
    evolution(month, (r) => r.unit + '/' + month.period.slice(5)),
    ['Desempenho mensal', context(month)],
  );

  page('Resultados por empresa', dateLine);
  if (month.comparison.length || year.comparison.length) {
    table('Mensal · ' + periodLabel(month.period), companyColumns, companyRows(month), [
      'Resultados por empresa',
      context(month),
    ]);
    if (y > 237) page('Resultados por empresa', context(year));
    table('Anual · ' + year.period, companyColumns, companyRows(year), [
      'Resultados por empresa',
      context(year),
    ]);
  } else paragraph('Nenhum registro de empresa para o escopo selecionado.');
  if (y > 213) page('Como ler o relatório', dateLine);
  title('Critérios de cálculo');
  paragraph(
    'Produção considera entregas e aprovações concluídas no portal. Cada thumb sem projeto informado conta como um projeto. Entregas no prazo consideram apenas os registros com prazo conhecido. Traços indicam dados futuros ou sem comparação. “Sem base” indica que os ganhos do período anterior foram zero.',
  );
  paragraph(
    'Valores em BRL. Conversão de USD na cotação de ' +
      currency(rate) +
      ' por dólar. A previsão usa a média de até três períodos encerrados. O fechamento usa os registros disponíveis na data de geração.',
  );
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setDrawColor(border);
    doc.line(left, 280, left + width, 280);
    text('THUMBS STUDIO  /  RELATÓRIO GERENCIAL', left, 286, 7, muted, true);
    text(i + ' / ' + doc.getNumberOfPages(), left + width, 286, 8, muted, false, {
      align: 'right',
    });
  }
  return new Uint8Array(doc.output('arraybuffer'));
}

export function excelReport(bundle) {
  const { month, year } = bundle;
  const sheets = [
    [
      'Resumo',
      [
        ['Relatório gerencial', bundle.name],
        ['USD em BRL', bundle.rate],
        [],
        ['Período', ...labels],
        ...[month, year].flatMap((r) => [
          [r.period, ...values(r.current)],
          [r.previousPeriod + ' (base)', ...values(r.previous)],
        ]),
        [],
        ['Previsão', 'Ganhos (BRL)'],
        [month.forecastPeriod, month.forecast],
        [year.forecastPeriod, year.forecast],
        [],
        [
          'Ganhos seguem entregas. Recebimentos seguem pagamentos. Saldo se refere às entregas do recorte.',
        ],
      ],
    ],
    ...[
      [month, 'Diário'],
      [year, 'Mensal do ano'],
    ].map(([r, label]) => [
      label,
      [
        [
          'Período',
          ...labels,
          'Ganhos anteriores (BRL)',
          'Recebimentos anteriores (BRL)',
          'Produzidas anteriormente',
        ],
        ...r.series.map((row) => [
          r.period + '-' + row.unit,
          ...(row.elapsed ? values(row) : Array(labels.length).fill(null)),
          ...(row.comparable
            ? [row.previousEarned, row.previousReceived, row.previousThumbnails]
            : []),
        ]),
      ],
    ]),
    [
      'Empresas',
      [
        ['Período', 'Empresa', ...labels, 'Ganhos anteriores (BRL)', 'Variação dos ganhos'],
        ...[month, year].flatMap((r) =>
          r.comparison.map((row) => [
            r.period,
            row.name,
            ...values(row),
            row.previous.earned,
            row.previous.earned
              ? (row.earned - row.previous.earned) / Math.abs(row.previous.earned)
              : null,
          ]),
        ),
      ],
    ],
  ];
  const root = 'http://schemas.openxmlformats.org';
  const sheetNS = root + '/spreadsheetml/2006/main';
  const relationships = (links) =>
    `<Relationships xmlns="${root}/package/2006/relationships">${links
      .map(
        ([type, target], i) =>
          `<Relationship Id="rId${i + 1}" Type="${root}/officeDocument/2006/relationships/${type}" Target="${target}"/>`,
      )
      .join('')}</Relationships>`;
  const cellRow = (row, r) =>
    `<row r="${r + 1}">${row
      .map((value, c) => {
        if (value == null) return '';
        const ref = String.fromCharCode(65 + c) + (r + 1);
        const style = r === 0 ? ' s="1"' : '';
        return typeof value === 'number'
          ? `<c r="${ref}"${style}><v>${value}</v></c>`
          : `<c r="${ref}"${style} t="inlineStr"><is><t>${esc(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')}</t></is></c>`;
      })
      .join('')}</row>`;
  const names = sheets.map((_, i) => 'worksheets/sheet' + (i + 1) + '.xml');
  const override = (part, type) =>
    `<Override PartName="/xl/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`;
  const files = {
    '[Content_Types].xml': `<Types xmlns="${root}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${override('workbook.xml', 'sheet.main')}${override('styles.xml', 'styles')}${names.map((part) => override(part, 'worksheet')).join('')}</Types>`,
    '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels': relationships([
      ...names.map((part) => ['worksheet', part]),
      ['styles', 'styles.xml'],
    ]),
    'xl/workbook.xml': `<workbook xmlns="${sheetNS}" xmlns:r="${root}/officeDocument/2006/relationships"><sheets>${sheets.map(([name], i) => `<sheet name="${esc(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/styles.xml': `<styleSheet xmlns="${sheetNS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF19233D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  sheets.forEach(([, rows], i) => {
    files['xl/' + names[i]] =
      `<worksheet xmlns="${sheetNS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="13" width="28" customWidth="1"/></cols><sheetData>${rows.map(cellRow).join('')}</sheetData></worksheet>`;
  });
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])),
  );
}
