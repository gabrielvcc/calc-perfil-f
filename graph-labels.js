import { isTransom } from './graph-model.js';

function visibleEnd(points, parameters) {
  // Only locate the end of the displayed polyline; the engineering values remain unchanged.
  for (let i = points.length - 1; i >= 0; i--) {
    const [x, y] = points[i];
    if (y >= parameters.y_min && y <= parameters.y_max) return [x, y];
    if (y < parameters.y_min && i > 0 && points[i - 1][1] > parameters.y_min) {
      const [previousX, previousY] = points[i - 1];
      return [previousX + (x - previousX) * (parameters.y_min - previousY) / (y - previousY), parameters.y_min];
    }
  }
  return null;
}

export function badgeTextOffset(letter, fontSize, fontFamily) {
  const context = document.createElement('canvas').getContext('2d');
  context.font = `bold ${fontSize}px ${fontFamily}`;
  context.textBaseline = 'middle';
  const metrics = context.measureText(letter);
  return (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
}

export function normalizeBadgeBaselines(svg) {
  const context = document.createElement('canvas').getContext('2d');
  svg.querySelectorAll('text').forEach((element) => {
    if (!/^[A-T]$/.test(element.textContent) || !['#fff', '#ffffff', 'white'].includes(element.getAttribute('fill'))) return;
    const size = parseFloat(element.style.fontSize);
    context.font = `${element.style.fontWeight || 'normal'} ${size}px ${element.style.fontFamily}`;
    context.textBaseline = 'alphabetic';
    const alphabetic = context.measureText(element.textContent).actualBoundingBoxAscent;
    context.textBaseline = 'middle';
    const middle = context.measureText(element.textContent).actualBoundingBoxAscent;
    // svg2pdf does not preserve the middle baseline with the embedded report font.
    element.setAttribute('dominant-baseline', 'alphabetic');
    element.setAttribute('y', Number(element.getAttribute('y') || 0) + alphabetic - middle);
  });
}

export function pressureLabels(data, { width, height, fontSize = 10, fontFamily = 'Poppins, sans-serif', codes = false, colors = [] }) {
  const p = data.parameters, occupied = [], markerPositions = [];
  const context = document.createElement('canvas').getContext('2d');
  context.font = `${fontSize}px ${fontFamily}`;
  const radius = (fontSize + 4) / 2;
  const clip = codes ? { ...p, y_min: p.y_min + (fontSize + 5) / height * (p.y_max - p.y_min) } : p;
  const horizontal = isTransom(data.profile);
  const sides = horizontal ? ['bottom', 'top'] : ['top', 'bottom'];
  const ends = data.curves.map((curve) => {
    const end = visibleEnd(curve.points, clip);
    return end && (end[0] < p.x_min || end[0] > p.x_max) ? null : end;
  });
  const reservedMarkers = codes ? ends.filter(Boolean).map(([x, y]) => {
    const px = (x - p.x_min) / (p.x_max - p.x_min) * width, py = (p.y_max - y) / (p.y_max - p.y_min) * height;
    return { left: px - radius, right: px + radius, top: py - radius, bottom: py + radius };
  }) : [];
  return data.curves.map((curve, index) => {
    const point = ends[index];
    if (!point || width <= 0 || height <= 0) return undefined;
    const value = curve.pressure.toLocaleString('pt-BR', { useGrouping: !codes, maximumFractionDigits: 2 });
    const x = (point[0] - p.x_min) / (p.x_max - p.x_min) * width;
    const y = (p.y_max - point[1]) / (p.y_max - p.y_min) * height;
    if (codes) {
      const rect = { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius };
      if (markerPositions.some((other) => rect.left < other.right + 2 && rect.right + 2 > other.left && rect.top < other.bottom + 2 && rect.bottom + 2 > other.top)) return undefined;
      markerPositions.push(rect); occupied.push(rect);
      const letter = String.fromCharCode(65 + index), items = [{ coord: point, value: curve.pressure }];
      const pressureSize = fontSize + 0.5;
      context.font = `${pressureSize}px ${fontFamily}`;
      const textWidth = context.measureText(value).width, textHeight = pressureSize + 3;
      const right = x - radius - 4;
      const side = sides.find((position) => {
        const top = position === 'top' ? y - radius - 3 - textHeight : y + radius + 3;
        const labelRect = { left: right - textWidth, right, top, bottom: top + textHeight };
        if (labelRect.left < 0 || labelRect.top < 0 || labelRect.bottom > height) return false;
        if ([...occupied, ...reservedMarkers].some((other) => labelRect.left < other.right + 2 && labelRect.right + 2 > other.left && labelRect.top < other.bottom + 2 && labelRect.bottom + 2 > other.top)) return false;
        occupied.push(labelRect); return true;
      });
      if (side) items.push({ coord: point, value: curve.pressure, symbolSize: 0, label: { show: true, position: 'left', formatter: () => value, align: 'right', verticalAlign: side === 'top' ? 'bottom' : 'top', distance: radius + 4, offset: [0, side === 'top' ? -radius - 3 : radius + 3], fontSize: pressureSize, fontFamily, fontWeight: 'normal', lineHeight: textHeight, color: '#233640', backgroundColor: 'transparent', textBorderWidth: 0, padding: 0 } });
      return { silent: true, animation: false, symbol: 'circle', symbolSize: radius * 2, itemStyle: { color: colors[index % colors.length] }, label: { show: true, position: 'inside', formatter: () => letter, align: 'center', verticalAlign: 'middle', offset: [0, badgeTextOffset(letter, fontSize, fontFamily)], fontSize, fontFamily, fontWeight: 'bold', lineHeight: fontSize, padding: 0, color: '#ffffff', textBorderWidth: 0 }, data: items };
    }
    const textWidth = context.measureText(value).width + 4, textHeight = fontSize + 4;
    const align = x >= textWidth + 8 ? 'right' : 'left', dx = align === 'right' ? -6 : 6;
    const left = x + dx - (align === 'right' ? textWidth : 0);
    const position = (align === 'right' ? sides : ['top', 'bottom']).find((side) => {
      const top = side === 'top' ? y - 5 - textHeight : y + 5;
      const rect = { left, right: left + textWidth, top, bottom: top + textHeight };
      if (rect.left < 0 || rect.right > width || rect.top < 0 || rect.bottom > height) return false;
      if (occupied.some((other) => rect.left < other.right + 2 && rect.right + 2 > other.left && rect.top < other.bottom + 2 && rect.bottom + 2 > other.top)) return false;
      occupied.push(rect);
      return true;
    });
    if (!position) return undefined;
    return {
      silent: true, animation: false, symbol: 'circle', symbolSize: 0,
      label: { show: true, formatter: () => value, position, align, verticalAlign: position === 'top' ? 'bottom' : 'top', distance: 5, offset: [dx, 0], fontSize, fontFamily, color: '#233640', backgroundColor: 'transparent', textBorderWidth: 0, padding: [1, 2] },
      data: [{ coord: point, value: curve.pressure }],
    };
  });
}
