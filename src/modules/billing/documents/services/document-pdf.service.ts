import { Injectable } from '@nestjs/common';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { DocumentContent } from '../interfaces/document-content.interface.js';

const FONT = asset('PT_Sans-Web-Regular.ttf');
const BOLD = asset('PT_Sans-Web-Bold.ttf');

const MARGIN = 56;
const LABEL_WIDTH = 150;
const ROW_GAP = 8;
const GROUP_GAP = 16;
const INK = '#1C252E';
const MUTED = '#637381';
const LINE = '#DFE3E8';

/** One page of labels and values, the same for every document of ours. */
@Injectable()
export class DocumentPdfService {
  render({ title, groups, note }: DocumentContent): Promise<Buffer> {
    const pdf = new PDFDocument({
      size: 'A4',
      margin: MARGIN,
      font: FONT,
      info: { Title: title },
    });
    const width = pdf.page.width - 2 * MARGIN;
    pdf.font(BOLD).fontSize(12).fillColor(MUTED).text('Klendo');
    pdf.moveDown(1.5).fontSize(18).fillColor(INK).text(title, { width });
    pdf.moveDown(1).fontSize(11);
    for (const rows of groups) {
      const line = pdf.y;
      pdf
        .moveTo(MARGIN, line)
        .lineTo(MARGIN + width, line)
        .strokeColor(LINE)
        .stroke();
      pdf.y = line + GROUP_GAP;
      for (const { label, value } of rows) {
        const top = pdf.y;
        pdf
          .font(FONT)
          .fillColor(MUTED)
          .text(label, MARGIN, top, { width: LABEL_WIDTH - ROW_GAP });
        const labelEnd = pdf.y;
        pdf.fillColor(INK).text(value, MARGIN + LABEL_WIDTH, top, {
          width: width - LABEL_WIDTH,
        });
        pdf.y = Math.max(labelEnd, pdf.y) + ROW_GAP;
      }
      pdf.y += GROUP_GAP - ROW_GAP;
    }
    pdf
      .fontSize(9)
      .fillColor(MUTED)
      .text(note, MARGIN, pdf.y + ROW_GAP, { width });
    return finished(pdf);
  }
}

function finished(pdf: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    pdf.end();
  });
}

function asset(name: string): string {
  return fileURLToPath(new URL(`../assets/${name}`, import.meta.url));
}
