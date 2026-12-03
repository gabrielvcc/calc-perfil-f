import { pdfCore } from './pdf-library.js';

const ink = '#203642', blue = '#176a9d', muted = '#556973', rule = '#bdced5';
function num(value, digits = 2) {
  return value == null || value === '' || !Number.isFinite(Number(value)) ? '—' :
    Number(value).toLocaleString('pt-BR', { maximumFractionDigits: digits });
}

// Rebuild the small map around the submitted point, independently of later pans or zooms.
async function mapPicture({ center, zoom }) {
  const canvas = document.createElement('canvas');
  canvas.width = 480; canvas.height = 232;
  const ctx = canvas.getContext('2d');
  const left = Math.round(center.x - canvas.width / 2), top = Math.round(center.y - canvas.height / 2);
  const tiles = [], controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + canvas.height - 1) / 256); y++) {
      for (let x = Math.floor(left / 256); x <= Math.floor((left + canvas.width - 1) / 256); x++) {
        const n = 2 ** zoom, tx = ((x % n) + n) % n;
        if (y < 0 || y >= n) continue;
        const sub = 'abc'[Math.abs(tx + y) % 3];
        tiles.push((async () => {
          const res = await fetch(`https://${sub}.tile.openstreetmap.org/${zoom}/${tx}/${y}.png`, { signal: controller.signal });
          if (!res.ok) throw new Error('Mapa indisponível');
          const bitmap = await createImageBitmap(await res.blob());
          try { ctx.drawImage(bitmap, x * 256 - left, y * 256 - top, 256, 256); } finally { bitmap.close(); }
        })());
      }
    }
    await Promise.all(tiles);
    const x = center.x - left, y = center.y - top;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, 2 * Math.PI);
    ctx.fillStyle = '#ae3421'; ctx.fill(); ctx.strokeStyle = 'white'; ctx.lineWidth = 3; ctx.stroke();
    return canvas.toDataURL('image/png');
  } catch { return null; }
  finally { clearTimeout(timeout); controller.abort(); }
}

function text(doc, value, x, y, size = 10, color = ink, weight = 'normal', options = {}) {
  doc.setFont('helvetica', weight); doc.setFontSize(size); doc.setTextColor(color);
  doc.text(value, x, y, options);
}

function section(doc, title, y) {
  text(doc, title, 16, y, 13, ink, 'bold');
  doc.setDrawColor(rule); doc.setLineWidth(0.25); doc.line(16, y + 3, 194, y + 3);
}

function pressureHighlight(doc, value) {
  const padding = 4, gap = 3;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11);
  const unitWidth = doc.getTextWidth('Pa');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(30);
  const fontSize = Math.min(30, 30 * (78 - padding * 2 - gap - unitWidth) / doc.getTextWidth(value));
  doc.setDrawColor('#8faebe');
  doc.setLineWidth(0.3); doc.rect(16, 43, 178, 20, 'S');
  text(doc, 'Pressão de ensaio', 20, 51, 12, blue, 'bold');
  text(doc, 'Maior pressão resultante em módulo', 20, 58, 9, muted);
  text(doc, value, 194 - padding - unitWidth - gap, 57, fontSize, blue, 'bold', { align: 'right' });
  text(doc, 'Pa', 194 - padding, 57, 11, muted, 'normal', { align: 'right' });
}

function building(doc, a, b, h) {
  // Oblique, schematic view: X is the longer plan dimension, Y the shorter, Z the height.
  const face = (vertices, color) => {
    doc.setFillColor(color); doc.setDrawColor('#587a89');
    const steps = vertices.slice(1).map(([x, y], i) => [x - vertices[i][0], y - vertices[i][1]]);
    doc.lines(steps, ...vertices[0], [1, 1], 'FD', true);
  };
  face([[129,109],[160,109],[160,88],[129,88]], '#d9eaf0');
  face([[160,109],[173,101],[173,80],[160,88]], '#aecbd7');
  face([[129,88],[160,88],[173,80],[142,80]], '#eff6f8');
  const right = { align: 'right' };
  text(doc, 'X: ' + num(a) + ' m', 149, 115, 8, ink, 'normal', right);
  text(doc, 'Y: ' + num(b) + ' m', 181, 110, 8, ink, 'normal', right);
  doc.line(176,80,176,101); doc.line(175,80,177,80); doc.line(175,101,177,101);
  text(doc, 'Z: ' + num(h) + ' m', 178, 92, 8, ink, 'normal', { maxWidth: 17 });
}

export async function downloadWindReport(report) {
  const { result: r, inputs: p, date, place } = report;
  const [PDF, picture] = await Promise.all([pdfCore(), mapPicture(report)]);
  const doc = new PDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: 'Memória de cálculo | Pressão de vento', subject: 'Pressão de ensaio da esquadria' });
  const right = { align: 'right' }, cp = r.cp.governing;
  text(doc, 'MEMÓRIA DE CÁLCULO', 16, 18, 9, blue, 'bold');
  text(doc, date.toLocaleDateString('pt-BR'), 194, 18, 9, muted, 'normal', right);
  text(doc, 'Pressão de vento', 16, 30, 25, ink, 'bold');
  text(doc, 'Esquadrias e fachadas  /  ABNT NBR 6123:2023', 16, 37, 10, muted);
  pressureHighlight(doc, num(r.pressao_ensaio, 0));

  section(doc, 'Local e edificação', 72);
  if (picture) {
    doc.addImage(picture, 'PNG', 16, 79, 92, 44.47);
    doc.setFillColor('#ffffff'); doc.rect(16, 119.5, 44, 4, 'F');
    text(doc, '© OpenStreetMap contributors', 17, 122.5, 6.5, muted);
    doc.link(16, 119.5, 44, 4, { url: 'https://www.openstreetmap.org/copyright' });
  } else {
    doc.setFillColor('#f3f6f7'); doc.rect(16, 79, 92, 44.47, 'F');
    text(doc, 'Imagem do mapa indisponível', 62, 102, 10, muted, 'normal', { align: 'center' });
  }
  const lat = Number(p.latitude).toFixed(5), lon = Number(p.longitude).toFixed(5);
  text(doc, 'Ponto do cálculo: ' + lat + ', ' + lon, 16, 130, 9, blue);
  doc.link(16, 125, 92, 7, { url: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${report.zoom}/${lat}/${lon}` });
  if (place) {
    doc.setFontSize(8);
    const lines = doc.splitTextToSize(place, 92);
    if (lines.length > 2) lines[1] = lines[1].slice(0, -3) + '...';
    text(doc, lines.slice(0, 2), 16, 136, 8, muted);
  }
  building(doc, Math.max(p.s2_largura_1, p.s2_largura_2), Math.min(p.s2_largura_1, p.s2_largura_2), p.s2_altura);
  text(doc, 'Planta retangular · esquema sem escala', 118, 125, 8, muted);

  section(doc, 'Fatores considerados', 150);
  const factor = (symbol, description, value, y) => {
    text(doc, symbol, 16, y, 11, blue, 'bold');
    text(doc, description, 30, y, 10, ink, 'normal', { maxWidth: 142 });
    text(doc, num(value, 4), 194, y, 11, ink, 'bold', right);
  };
  factor('S1', p.s1_titulo, r.s1, 162);
  factor('S2', p.s2_titulo + ' · Classe ' + r.s2.class + ' para vedações', r.s2.value, 175);
  text(doc, 'Bm = ' + num(r.s2.meteorological?.bm) + '   ·   Fr = ' + num(r.s2.gust_factor) + '   ·   p = ' + num(r.s2.meteorological?.p, 3), 30, 181, 8, muted);
  factor('S3', p.s3_titulo + (r.s3.sealing_factor_applied ? ' · Redução para vedações: ' + num(r.s3.base) + ' × 0,92' : ' · Sem redução para vedações'), r.s3.effective, 193);

  section(doc, 'Vento e pressão na fachada', 208);
  const metric = (x, label, value) => { text(doc, label, x, 220, 9, muted); text(doc, value, x, 227, 13, ink, 'bold'); };
  metric(16, 'V0 · Região ' + r.regiao, num(r.v0) + ' m/s');
  metric(78, 'Vk · Característica', r.vk == null ? 'Não informada' : num(r.vk) + ' m/s');
  metric(141, 'q · Pressão dinâmica', num(r.q, 0) + ' Pa');
  const angle = String(cp.wind_angle).replace(/^α\s*=\s*/, '');
  text(doc, 'Tabela 6 · Zona ' + cp.zone + ' · Direção ' + angle + (r.cp.interpolation ? ' · Interpolação linear de a/b' : ''), 16, 239, 10);
  text(doc, 'Cpe = ' + num(cp.cpe, 3) + '     Cpi = ' + num(cp.cpi, 3) + '     Cp resultante = ' + num(cp.cp, 3), 16, 247, 10);
  doc.setDrawColor(rule); doc.line(16, 252, 194, 252);
  text(doc, 'Pressão positiva', 16, 260, 9, muted); text(doc, num(r.cp.positive_pressure, 0) + ' Pa', 16, 268, 14, ink, 'bold');
  text(doc, 'Pressão negativa', 108, 260, 9, muted); text(doc, num(r.cp.negative_pressure, 0) + ' Pa', 108, 268, 14, ink, 'bold');
  doc.line(16, 279, 194, 279);
  text(doc, 'calculoperfil.gabrielvc.com.br', 16, 286, 9, blue);
  doc.link(16, 281, 50, 7, { url: 'https://calculoperfil.gabrielvc.com.br' });
  doc.save('pressao-de-vento-' + date.toISOString().slice(0, 10) + '.pdf');
  return Boolean(picture);
}
