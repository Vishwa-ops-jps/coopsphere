const LOGO_URL = `${window.location.origin}/assets/shri-chidambara-cooperative-bank-logo.png`;

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type PrintableColumn = {
  header: string;
  align?: 'left' | 'right';
};

export function openPrintableDocument(opts: {
  title: string;
  subtitle?: string;
  summaryPairs?: Array<[string, string]>;
  columns?: PrintableColumn[];
  rows?: Array<Array<string | number>>;
  footerNote?: string;
}) {
  const win = window.open('', '_blank', 'width=860,height=720');
  if (!win) {
    window.print();
    return;
  }

  const summaryHtml = (opts.summaryPairs || [])
    .map(
      ([k, v]) =>
        `<div class="pair"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`
    )
    .join('');

  const tableHtml =
    opts.columns && opts.rows
      ? `<table>
          <thead><tr>${opts.columns
            .map(
              (c) =>
                `<th style="text-align:${c.align === 'right' ? 'right' : 'left'}">${escapeHtml(
                  c.header
                )}</th>`
            )
            .join('')}</tr></thead>
          <tbody>${opts.rows
            .map(
              (r) =>
                `<tr>${r
                  .map(
                    (cell, idx) =>
                      `<td style="text-align:${
                        opts.columns?.[idx]?.align === 'right' ? 'right' : 'left'
                      }">${escapeHtml(cell)}</td>`
                  )
                  .join('')}</tr>`
            )
            .join('')}</tbody>
        </table>`
      : '';

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(opts.title)} — Shri Chidambara Bank</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; color: #172D4D; margin: 24px; }
    .hdr { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #082F68; padding-bottom: 12px; margin-bottom: 16px; }
    .hdr img { width: 58px; height: 58px; object-fit: contain; }
    .bank { font-family: Georgia, serif; font-size: 16px; font-weight: 700; color: #082F68; }
    .sub { font-size: 12px; color: #5B6B82; margin-top: 2px; }
    h1 { font-family: Georgia, serif; font-size: 19px; color: #082F68; margin: 0 0 4px; }
    .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin: 14px 0 18px; }
    .pair { border: 1.5px solid #082F68; border-radius: 8px; padding: 8px 10px; }
    .pair span { display: block; font-size: 11px; color: #5B6B82; }
    .pair strong { font-size: 14px; color: #082F68; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12.5px; }
    th { background: #082F68; color: #fff; padding: 8px 10px; }
    td { padding: 7px 10px; border-bottom: 1px solid #E4E8EF; }
    tr:nth-child(even) td { background: #F5F7FB; }
    .foot { margin-top: 20px; font-size: 11px; color: #5B6B82; border-top: 1px solid #E4E8EF; padding-top: 8px; display: flex; justify-content: space-between; }
    @media print { .no-print { display: none; } body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="hdr">
    <img src="${LOGO_URL}" alt="Bank Logo" />
    <div>
      <div class="bank">SHRI CHIDAMBARA SOUHARADA PATTINA SAHAKARI NIYAMITA</div>
      <div class="sub">Bengaluru · Official Banking Document</div>
    </div>
  </div>
  <h1>${escapeHtml(opts.title)}</h1>
  ${opts.subtitle ? `<div class="sub">${escapeHtml(opts.subtitle)}</div>` : ''}
  ${summaryHtml ? `<div class="summary">${summaryHtml}</div>` : ''}
  ${tableHtml}
  <div class="foot">
    <span>${escapeHtml(opts.footerNote || 'System generated document — Shri Chidambara Bank')}</span>
    <span>Printed: ${escapeHtml(new Date().toLocaleString())}</span>
  </div>
  <div class="no-print" style="margin-top:16px">
    <button onclick="window.print()" style="padding:8px 16px;background:#082F68;color:#fff;border:0;border-radius:6px;cursor:pointer;">Save as PDF / Print</button>
  </div>
  <script>setTimeout(() => window.print(), 250);</script>
</body>
</html>`);
  win.document.close();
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
