import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Setting } from '../models/index.js';

let APP_NAME = 'Laxika Enterprises';

function imageBuffer(source) {
  if (!source || typeof source !== 'string') return null;
  const match = source.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) return null;
  return Buffer.from(match[2], 'base64');
}

/**
 * Stream an Excel workbook to the response (Memory Efficient).
 */
export async function sendExcel(res, { filename, sheetName, columns, rows }) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);

  const options = {
    stream: res, // write directly to response
    useStyles: true,
    useSharedStrings: true
  };

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter(options);
  const worksheet = workbook.addWorksheet(sheetName || 'Report');

  // 1. Setup Columns
  worksheet.columns = columns.map(c => ({
    header: c.header.toUpperCase(),
    key: c.key,
    width: c.width || 20
  }));

  // 2. Add Data
  rows.forEach((row) => {
    worksheet.addRow(row).commit();
  });

  await workbook.commit();
}


/**
 * Stream a simple tabular PDF report.
 * sections: [{ heading, lines: [string] , table?: { headers: [], rows: [[]] } }]
 */
export function sendPdf(res, { filename, title, subtitle, sections = [], company = null }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
  doc.pipe(res);

  const appLogo = imageBuffer(company?.appLogo);
  const companyLogo = imageBuffer(company?.logo);
  const appName = company?.appName || APP_NAME;

  doc.rect(0, 0, doc.page.width, 88).fill('#2563eb');
  if (appLogo) doc.image(appLogo, 40, 16, { fit: [48, 48] });
  else {
    doc.roundedRect(40, 16, 48, 48, 12).fill('#1d4ed8');
    doc.fill('#ffffff').fontSize(14).font('Helvetica-Bold').text('BS', 40, 31, { width: 48, align: 'center' });
  }
  doc.fill('#ffffff').fontSize(18).font('Helvetica-Bold').text(appName, 96, 24);
  doc.fontSize(9).font('Helvetica').text(new Date().toLocaleString(), 96, 48);

  if (company?.name) {
    if (companyLogo) doc.image(companyLogo, doc.page.width - 92, 16, { fit: [48, 48] });
    else {
      doc.roundedRect(doc.page.width - 92, 16, 48, 48, 10).fill('#1d4ed8');
      doc.fill('#ffffff').fontSize(14).font('Helvetica-Bold').text((company.name || 'C').slice(0, 2).toUpperCase(), doc.page.width - 92, 32, { width: 48, align: 'center' });
    }
    doc.fill('#ffffff').fontSize(10).font('Helvetica-Bold').text(company.name, 168, 24, { align: 'right', width: doc.page.width - 260 });
    const detailLines = [company.email, company.phone, company.address].filter(Boolean);
    doc.fill('#dbeafe').fontSize(8).font('Helvetica').text(detailLines.join(' · '), 168, 42, { align: 'right', width: doc.page.width - 260 });
  }
  doc.moveDown(2);
  doc.fill('#0f172a').fontSize(16).font('Helvetica-Bold').text(title, 40, 90);
  if (subtitle) doc.fontSize(10).fill('#64748b').font('Helvetica').text(subtitle);
  doc.moveDown();

  for (const sec of sections) {
    if (doc.y > doc.page.height - 120) doc.addPage();
    doc.moveDown(0.8);
    if (sec.heading) {
      doc.fontSize(11).fill('#1e40af').font('Helvetica-Bold').text(sec.heading.toUpperCase());
      doc.moveDown(0.2);
      doc.moveTo(40, doc.y).lineTo(150, doc.y).lineWidth(1.5).strokeColor('#3b82f6').stroke();
      doc.moveDown(0.4);
    }
    if (sec.lines) {
      doc.fontSize(10).fill('#334155').font('Helvetica');
      sec.lines.forEach((l) => doc.text(l, { lineGap: 2 }));
    }
    if (sec.table) {
      const { headers, rows } = sec.table;
      const colWidth = (doc.page.width - 80) / headers.length;
      let y = doc.y + 10;

      // header background
      doc.rect(40, y - 4, doc.page.width - 80, 20).fill('#f8fafc');

      // header text
      doc.fontSize(9).font('Helvetica-Bold').fill('#1e293b');
      headers.forEach((h, i) => doc.text(String(h).toUpperCase(), 40 + i * colWidth, y, { width: colWidth - 6 }));

      y = doc.y + 6;
      doc.moveTo(40, y).lineTo(doc.page.width - 40, y).lineWidth(0.5).strokeColor('#cbd5e1').stroke();

      // rows
      doc.font('Helvetica').fill('#334155').fontSize(9);
      for (const row of rows) {
        y = doc.y + 6;
        if (y > doc.page.height - 100) {
          doc.addPage();
          y = 40;
          // Redraw header on new page? (Optional improvement)
        }
        row.forEach((cell, i) =>
          doc.text(String(cell ?? ''), 40 + i * colWidth, y, { width: colWidth - 6 })
        );
        doc.moveDown(0.5);
      }
      doc.moveDown();
    }
  }

  // Footer / Signatories
  if (doc.y > doc.page.height - 100) doc.addPage();
  const footerY = doc.page.height - 80;
  doc.moveTo(40, footerY).lineTo(180, footerY).lineWidth(0.5).strokeColor('#000').stroke();
  doc.moveTo(doc.page.width - 180, footerY).lineTo(doc.page.width - 40, footerY).stroke();

  doc.fontSize(9).fill('#000').font('Helvetica-Bold');
  doc.text('PREPARED BY', 40, footerY + 8, { width: 140, align: 'center' });
  doc.text('AUTHORIZED SIGNATORY', doc.page.width - 180, footerY + 8, { width: 140, align: 'center' });

  doc.fontSize(8).fill('#94a3b8').text('Generated automatically by Laxika Enterprises ERP System', 0, doc.page.height - 30, { align: 'center', width: doc.page.width });

  doc.end();
}

/**
 * Generate a PDF Buffer for Outlet Monthly Ledger Statement.
 */
export async function generateOutletLedgerPDFBuffer({ companyName, outletName, dateRange, transactions = [], summary = {} }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const buffers = [];
      doc.on('data', b => buffers.push(b));
      doc.on('end', () => resolve(Buffer.concat(buffers)));

      // Title & Branding
      doc.fillColor('#2563eb').fontSize(20).font('Helvetica-Bold').text('LAXIKA ENTERPRISES', 40, 40);
      doc.fillColor('#64748b').fontSize(10).font('Helvetica').text('Trading * Distribution * Growth', 40, 65);

      doc.fillColor('#1e293b').fontSize(14).font('Helvetica-Bold').text('MONTHLY STATEMENT OF ACCOUNT', 40, 90);
      doc.moveTo(40, 110).lineTo(doc.page.width - 40, 110).lineWidth(1).strokeColor('#e2e8f0').stroke();

      // Meta Information Box
      doc.fontSize(10).font('Helvetica-Bold').fillColor('#1e293b').text(`Outlet / Partner: ${outletName}`, 40, 120);
      doc.font('Helvetica').fillColor('#64748b').text(`Period: ${dateRange}`, 40, 135);
      doc.text(`Company: ${companyName || 'Laxika Enterprises'}`, 40, 150);
      doc.text(`Generated On: ${new Date().toLocaleDateString()}`, doc.page.width - 240, 120, { align: 'right', width: 200 });

      // Summary Box
      const boxY = 175;
      doc.rect(40, boxY, doc.page.width - 80, 50).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.fillColor('#1e293b').fontSize(9).font('Helvetica-Bold');
      doc.text(`Total Sales Bills: NPR ${(summary.totalInvoices || 0).toLocaleString()}`, 50, boxY + 12);
      doc.text(`Payments Received: NPR ${(summary.totalPayments || 0).toLocaleString()}`, 220, boxY + 12);
      doc.text(`Sales Returns: NPR ${(summary.totalReturns || 0).toLocaleString()}`, 400, boxY + 12);
      doc.fontSize(10).fillColor('#2563eb').text(`Closing Balance: NPR ${(summary.closingBalance || 0).toLocaleString()}`, 50, boxY + 30);

      // Table Headers
      let y = 245;
      doc.rect(40, y, doc.page.width - 80, 22).fill('#2563eb');
      doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold');
      doc.text('Date', 45, y + 6, { width: 75 });
      doc.text('Type / Ref', 125, y + 6, { width: 140 });
      doc.text('Debit (+)', 270, y + 6, { width: 80, align: 'right' });
      doc.text('Credit (-)', 355, y + 6, { width: 80, align: 'right' });
      doc.text('Balance (NPR)', 440, y + 6, { width: 105, align: 'right' });

      y += 26;
      doc.font('Helvetica').fontSize(9);

      for (let i = 0; i < transactions.length; i++) {
        const t = transactions[i];
        if (y > doc.page.height - 80) {
          doc.addPage();
          y = 40;
        }

        const bg = (i % 2 === 0) ? '#ffffff' : '#f8fafc';
        doc.rect(40, y - 4, doc.page.width - 80, 20).fill(bg);

        doc.fillColor('#334155');
        doc.text(String(t.date || ''), 45, y, { width: 75 });
        doc.text(String(t.ref || ''), 125, y, { width: 140 });
        doc.fillColor(t.debit ? '#16a34a' : '#94a3b8').text(t.debit ? `+${t.debit.toLocaleString()}` : '-', 270, y, { width: 80, align: 'right' });
        doc.fillColor(t.credit ? '#dc2626' : '#94a3b8').text(t.credit ? `-${t.credit.toLocaleString()}` : '-', 355, y, { width: 80, align: 'right' });
        doc.fillColor('#0f172a').font('Helvetica-Bold').text(`${(t.runningBalance || 0).toLocaleString()}`, 440, y, { width: 105, align: 'right' }).font('Helvetica');

        y += 20;
      }

      // Footer
      const footerY = doc.page.height - 50;
      doc.fontSize(8).fillColor('#94a3b8').text('This is an official computer generated statement by Laxika Enterprises ERP System', 0, footerY, { align: 'center', width: doc.page.width });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
