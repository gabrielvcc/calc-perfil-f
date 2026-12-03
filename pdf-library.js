export function loadReportScript(url) {
  return new Promise((resolve, reject) => {
    const element = document.createElement('script');
    const fail = () => { clearTimeout(timer); element.remove(); reject(new Error('N\u00e3o foi poss\u00edvel carregar a exporta\u00e7\u00e3o PDF. Tente novamente.')); };
    const timer = setTimeout(fail, 30000);
    element.src = url;
    element.onload = () => { clearTimeout(timer); resolve(); };
    element.onerror = fail;
    document.head.append(element);
  });
}

let pdfCoreReady;
export function pdfCore() {
  if (!pdfCoreReady) pdfCoreReady = (async () => {
    if (!window.jspdf?.jsPDF) await loadReportScript('https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js');
    if (!window.jspdf?.jsPDF) throw new Error('Não foi possível carregar a biblioteca de PDF.');
    return window.jspdf.jsPDF;
  })().catch((error) => { pdfCoreReady = null; throw error; });
  return pdfCoreReady;
}
