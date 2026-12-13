import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const LOGO_URL = `${window.location.origin}/assets/shri-chidambara-cooperative-bank-logo.png`;

export type PrintableColumn = {
  header: string;
  align?: 'left' | 'right';
};

function cleanPdfText(value: unknown): string {
  return String(value ?? '').replace(/₹/g, 'Rs. ');
}

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch(LOGO_URL);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function openPrintableDocument(opts: {
  title: string;
  subtitle?: string;
  summaryPairs?: Array<[string, string]>;
  columns?: PrintableColumn[];
  rows?: Array<Array<string | number>>;
  footerNote?: string;
}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 36;
  let y = 32;

  const logoData = await loadLogoDataUrl();
  if (logoData) {
    try {
      doc.addImage(logoData, 'PNG', margin, y, 42, 42);
    } catch {
      // Ignore logo render failure and continue with text header.
    }
  }

  const textX = logoData ? margin + 52 : margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(8, 47, 104);
  doc.text('SHRI CHIDAMBARA SOUHARADA PATTINA SAHAKARI NIYAMITA', textX, y + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(91, 107, 130);
  doc.text('Bengaluru · Official Banking Document', textX, y + 32);

  y += 52;
  doc.setDrawColor(8, 47, 104);
  doc.setLineWidth(1.5);
  doc.line(margin, y, pageWidth - margin, y);
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(8, 47, 104);
  doc.text(cleanPdfText(opts.title), margin, y);
  y += 16;

  if (opts.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(91, 107, 130);
    doc.text(cleanPdfText(opts.subtitle), margin, y);
    y += 16;
  }

  if (opts.summaryPairs && opts.summaryPairs.length > 0) {
    const colW = (pageWidth - margin * 2 - 10) / 2;
    for (let i = 0; i < opts.summaryPairs.length; i += 2) {
      const rowPairs = opts.summaryPairs.slice(i, i + 2);
      rowPairs.forEach(([k, v], idx) => {
        const bx = margin + idx * (colW + 10);
        doc.setDrawColor(8, 47, 104);
        doc.setLineWidth(0.8);
        doc.roundedRect(bx, y, colW, 38, 4, 4);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(91, 107, 130);
        doc.text(cleanPdfText(k), bx + 8, y + 13);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(23, 45, 77);
        doc.text(cleanPdfText(v), bx + 8, y + 29, { maxWidth: colW - 16 });
      });
      y += 46;
    }
  }

  if (opts.columns && opts.rows) {
    autoTable(doc, {
      startY: y + 4,
      margin: { left: margin, right: margin },
      head: [opts.columns.map((c) => cleanPdfText(c.header))],
      body: opts.rows.map((r) => r.map((cell) => cleanPdfText(cell))),
      styles: { fontSize: 9, cellPadding: 6, textColor: [23, 45, 77] },
      headStyles: { fillColor: [8, 47, 104], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 247, 251] },
      columnStyles: opts.columns.reduce<Record<number, { halign: 'left' | 'right' }>>(
        (acc, c, idx) => {
          if (c.align === 'right') acc[idx] = { halign: 'right' };
          return acc;
        },
        {}
      ),
    });
    const lastY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    y = (lastY || y) + 20;
  } else {
    y += 12;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(91, 107, 130);
  doc.text(
    cleanPdfText(opts.footerNote || 'System generated document — Shri Chidambara Bank'),
    margin,
    Math.min(y, doc.internal.pageSize.getHeight() - 28)
  );
  doc.text(
    `Generated: ${new Date().toLocaleString()}`,
    pageWidth - margin,
    Math.min(y, doc.internal.pageSize.getHeight() - 28),
    { align: 'right' }
  );

  const slug = opts.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const filename = `shri-chidambara-${slug || 'document'}.pdf`;

  const pdfBlob = doc.output('blob');
  try {
    const file = new File([pdfBlob], filename, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title: opts.title, files: [file] });
      return;
    }
  } catch {
    // Fall back to direct browser download
  }

  doc.save(filename);
}

export async function compressImageFile(file: File, maxDim = 480, quality = 0.72): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}
