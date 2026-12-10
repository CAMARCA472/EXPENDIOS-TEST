import sharp from 'sharp';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const SIGNED_CUENTAS_DRIVE_ROOT = 'Cuentas de Cobro Firmadas - CAMARCA 4-72';

const CENTRO_OPERATIVO_PRIORITY: Record<string, number> = {
  'PO.ARAUCA': 0,
  'PO.BUCARAMANGA': 1,
  'PO.CUCUTA': 2,
  'PO.SAN GIL': 3,
  'PO.VALLEDUPAR': 4,
};

export function sanitizeFilePart(raw: string, fallback = 'DOC'): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || fallback;
}

export function extractMonthAndYearFromPeriod(periodo: string): { mes: string; anio: string } {
  const upper = String(periodo || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const meses = [
    'ENERO',
    'FEBRERO',
    'MARZO',
    'ABRIL',
    'MAYO',
    'JUNIO',
    'JULIO',
    'AGOSTO',
    'SEPTIEMBRE',
    'OCTUBRE',
    'NOVIEMBRE',
    'DICIEMBRE',
  ];
  const mes = meses.find((m) => upper.includes(m)) || 'MES';
  const yearMatch = upper.match(/20\d{2}/);
  const anio = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
  return { mes, anio };
}

export function buildSignedCuentaPdfFilename(params: {
  municipio: string;
  cedula: string;
  mes: string;
  anio: string;
}): string {
  const mun = sanitizeFilePart(params.municipio, 'EXPENDIO');
  const ced = String(params.cedula || '').replace(/\D/g, '') || 'SIN_CC';
  const mes = sanitizeFilePart(params.mes, 'MES');
  const anio = String(params.anio || '').replace(/\D/g, '').slice(0, 4) || String(new Date().getFullYear());
  return `Cuenta_Firmada_${mun}_${ced}_${mes}_${anio}.pdf`;
}

export function buildSignedCuentaS3Key(params: {
  municipio: string;
  cedula: string;
  mes: string;
  anio: string;
  timestamp?: number;
}): string {
  const mun = sanitizeFilePart(params.municipio, 'EXPENDIO');
  const ced = String(params.cedula || '').replace(/\D/g, '') || 'SIN_CC';
  const mes = sanitizeFilePart(params.mes, 'MES');
  const anio = String(params.anio || '').replace(/\D/g, '').slice(0, 4) || String(new Date().getFullYear());
  const ts = params.timestamp || Date.now();
  return `cuentas_firmadas/${anio}/${mes}/${mun}_${ced}_${ts}.pdf`;
}

export function getCentroOperativoRank(centroOperativo?: string): number {
  const clean = String(centroOperativo || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '');
  if (clean.includes('ARAUCA')) return CENTRO_OPERATIVO_PRIORITY['PO.ARAUCA'];
  if (clean.includes('BUCARAMANGA') || clean.includes('BGA')) return CENTRO_OPERATIVO_PRIORITY['PO.BUCARAMANGA'];
  if (clean.includes('CUCUTA')) return CENTRO_OPERATIVO_PRIORITY['PO.CUCUTA'];
  if (clean.includes('SANGIL') || (clean.includes('SAN') && clean.includes('GIL'))) {
    return CENTRO_OPERATIVO_PRIORITY['PO.SAN GIL'];
  }
  if (clean.includes('VALLEDUPAR')) return CENTRO_OPERATIVO_PRIORITY['PO.VALLEDUPAR'];
  return 99;
}

/**
 * Optimiza y ultracomprime una imagen de cuenta de cobro firmada para PDF legible (~60-160 KB).
 * Genera JPEG baseline (no progresivo) compatible 100% con pdf-lib.
 */
export async function compressImageForSignedPdf(inputBuffer: Buffer): Promise<{
  jpegBuffer: Buffer;
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
}> {
  const originalBytes = inputBuffer.length;

  const pipeline = sharp(inputBuffer, { failOn: 'none' })
    .rotate()
    .resize({
      width: 1180,
      height: 1540,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .grayscale()
    .normalize()
    .sharpen({ sigma: 0.75 });

  let jpegBuffer = await pipeline
    .jpeg({
      quality: 58,
      mozjpeg: true,
      progressive: false,
    })
    .toBuffer();

  // Si aún supera 220 KB, aplicar una segunda pasada más compacta preservando legibilidad de texto/firma
  if (jpegBuffer.length > 220 * 1024) {
    jpegBuffer = await sharp(inputBuffer, { failOn: 'none' })
      .rotate()
      .resize({
        width: 1020,
        height: 1340,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 0.6 })
      .jpeg({
        quality: 48,
        mozjpeg: true,
        progressive: false,
      })
      .toBuffer();
  }

  const meta = await sharp(jpegBuffer).metadata();
  return {
    jpegBuffer,
    width: meta.width || 1000,
    height: meta.height || 1300,
    originalBytes,
    compressedBytes: jpegBuffer.length,
  };
}

/**
 * Respaldo OCR local con Tesseract.js cuando la API de Gemini no devolvió texto OCR.
 */
export async function extractOcrTextWithTesseract(imageBuffer: Buffer): Promise<string> {
  try {
    const tesseractMod: any = await import('tesseract.js');
    const createWorker = tesseractMod.createWorker || tesseractMod.default?.createWorker;
    if (typeof createWorker !== 'function') return '';

    const worker = await createWorker('spa');
    try {
      const result = await Promise.race([
        worker.recognize(imageBuffer),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 15000)),
      ]);
      const text = (result as any)?.data?.text || '';
      return String(text).trim();
    } finally {
      try {
        await worker.terminate();
      } catch {}
    }
  } catch (err: any) {
    console.warn('[OCR Fallback] Tesseract no disponible o falló:', err?.message || err);
    return '';
  }
}

/**
 * Sanitiza texto OCR para codificación WinAnsi segura de StandardFonts.Helvetica en pdf-lib.
 */
function sanitizeWinAnsiText(raw: string): string {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Genera un PDF tamaño Carta ultracomprimido con:
 * 1) La imagen escaneada comprimida en alta legibilidad (escala de grises optimizada)
 * 2) Una capa de texto OCR invisible (opacity: 0) encima para búsqueda Ctrl+F, copiado y lectura automatizada.
 */
export async function buildUltraCompressedOcrPdf(params: {
  inputImageBuffer: Buffer;
  ocrText: string;
  metadata: {
    municipio: string;
    encargado: string;
    cedula: string;
    periodo: string;
    centroOperativo?: string;
    valor?: number;
  };
}): Promise<{
  pdfBuffer: Buffer;
  sizeBytes: number;
  originalImageBytes: number;
  compressedImageBytes: number;
  ocrTextEmbedded: string;
}> {
  const compressed = await compressImageForSignedPdf(params.inputImageBuffer);
  const pdfDoc = await PDFDocument.create();

  const { municipio, encargado, cedula, periodo, centroOperativo, valor } = params.metadata;
  pdfDoc.setTitle(`Cuenta de Cobro Firmada - ${municipio} - ${periodo}`);
  pdfDoc.setAuthor(encargado || 'CAMARCA S.A.S.');
  pdfDoc.setSubject(`Cuenta de Cobro Firmada ${periodo} | C.C. ${cedula} | ${municipio}`);
  pdfDoc.setKeywords([
    'Cuenta de Cobro',
    'CAMARCA',
    '4-72',
    municipio,
    cedula,
    periodo,
    centroOperativo || '',
  ].filter(Boolean));
  pdfDoc.setCreator('CAMARCA S.A.S. - Escáner Magia Pro OCR');
  pdfDoc.setProducer('CAMARCA PDF-OCR UltraCompress Engine');

  // Tamaño Carta estándar en puntos (8.5 x 11 in = 612 x 792 pt)
  const pageWidth = 612;
  const pageHeight = 792;
  const page = pdfDoc.addPage([pageWidth, pageHeight]);

  // 1. Insertar imagen escaneada ajustada a página Carta preservando proporción
  const jpgImage = await pdfDoc.embedJpg(compressed.jpegBuffer);
  const margin = 12;
  const maxW = pageWidth - margin * 2;
  const maxH = pageHeight - margin * 2;
  const scale = Math.min(maxW / compressed.width, maxH / compressed.height);
  const drawW = compressed.width * scale;
  const drawH = compressed.height * scale;
  const drawX = (pageWidth - drawW) / 2;
  const drawY = (pageHeight - drawH) / 2;

  page.drawImage(jpgImage, {
    x: drawX,
    y: drawY,
    width: drawW,
    height: drawH,
  });

  // 2. Incrustar capa de texto OCR invisible (buscable y seleccionable)
  const headerSummary = [
    `CUENTA DE COBRO FIRMADA - ${periodo}`,
    `MUNICIPIO: ${municipio}${centroOperativo ? ` | CENTRO OPERATIVO: ${centroOperativo}` : ''}`,
    `ENCARGADO: ${encargado} | CEDULA: ${cedula}`,
    valor ? `VALOR: ${valor}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const combinedOcr = sanitizeWinAnsiText(
    params.ocrText ? `${params.ocrText}\n\n${headerSummary}` : headerSummary
  );

  if (combinedOcr) {
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontSize = 7.5;
    const lineHeight = 9.5;
    const maxLineChars = 95;
    const rawLines = combinedOcr.split('\n');
    const wrappedLines: string[] = [];

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (trimmed.length <= maxLineChars) {
        wrappedLines.push(trimmed);
      } else {
        const words = trimmed.split(' ');
        let current = '';
        for (const w of words) {
          if ((current + ' ' + w).trim().length > maxLineChars) {
            if (current) wrappedLines.push(current);
            current = w.slice(0, maxLineChars);
          } else {
            current = (current + ' ' + w).trim();
          }
        }
        if (current) wrappedLines.push(current);
      }
    }

    const maxLinesOnPage = Math.floor((pageHeight - 36) / lineHeight);
    let cursorY = pageHeight - 24;

    for (let i = 0; i < Math.min(wrappedLines.length, maxLinesOnPage); i++) {
      const line = wrappedLines[i];
      try {
        page.drawText(line, {
          x: 20,
          y: cursorY,
          size: fontSize,
          font,
          color: rgb(0, 0, 0),
          opacity: 0,
        });
      } catch {
        // Ignorar línea con caracteres no representables
      }
      cursorY -= lineHeight;
    }
  }

  const pdfBytes = await pdfDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
    objectsPerTick: 50,
  });
  const pdfBuffer = Buffer.from(pdfBytes);

  return {
    pdfBuffer,
    sizeBytes: pdfBuffer.length,
    originalImageBytes: compressed.originalBytes,
    compressedImageBytes: compressed.compressedBytes,
    ocrTextEmbedded: combinedOcr,
  };
}

// ============================================================
// GOOGLE DRIVE SERVER-SIDE FOLDER & PDF ARCHIVE HELPERS
// ============================================================

function escapeDriveQueryValue(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function ensureDriveFolderServer(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const escapedName = escapeDriveQueryValue(folderName);
  const parentClause = parentId ? ` and '${escapeDriveQueryValue(parentId)}' in parents` : '';
  const query = `name='${escapedName}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parentClause}`;

  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink)&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!searchRes.ok) {
    const errText = await searchRes.text().catch(() => '');
    const err: any = new Error(`Error buscando carpeta "${folderName}" en Google Drive (HTTP ${searchRes.status}): ${errText}`);
    err.status = searchRes.status;
    throw err;
  }

  const searchJson = (await searchRes.json()) as any;
  if (Array.isArray(searchJson.files) && searchJson.files.length > 0) {
    return {
      id: searchJson.files[0].id,
      name: searchJson.files[0].name,
      webViewLink: searchJson.files[0].webViewLink,
    };
  }

  const createBody: Record<string, any> = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) {
    createBody.parents = [parentId];
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(createBody),
    }
  );

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    const err: any = new Error(`Error creando carpeta "${folderName}" en Google Drive (HTTP ${createRes.status}): ${errText}`);
    err.status = createRes.status;
    throw err;
  }

  const created = (await createRes.json()) as any;
  return {
    id: created.id,
    name: created.name,
    webViewLink: created.webViewLink,
  };
}

/**
 * Garantiza la jerarquía de carpetas:
 *   Cuentas de Cobro Firmadas - CAMARCA 4-72 / {ANIO} / {MES}
 */
export async function ensureMonthlySignedAccountsDriveFolder(
  accessToken: string,
  anio: string,
  mes: string
): Promise<{
  rootFolder: { id: string; name: string; webViewLink?: string };
  yearFolder: { id: string; name: string; webViewLink?: string };
  monthFolder: { id: string; name: string; webViewLink?: string };
  folderPath: string;
}> {
  const cleanAnio = String(anio || new Date().getFullYear()).trim();
  const cleanMes = sanitizeFilePart(mes, 'MES');

  const rootFolder = await ensureDriveFolderServer(accessToken, SIGNED_CUENTAS_DRIVE_ROOT);
  const yearFolder = await ensureDriveFolderServer(accessToken, cleanAnio, rootFolder.id);
  const monthFolder = await ensureDriveFolderServer(accessToken, cleanMes, yearFolder.id);

  return {
    rootFolder,
    yearFolder,
    monthFolder,
    folderPath: `${cleanAnio}/${cleanMes}`,
  };
}

/**
 * Sube o actualiza un PDF dentro de la carpeta mensual de Google Drive sin duplicar archivos.
 */
export async function uploadOrUpdatePdfInDriveFolder(params: {
  accessToken: string;
  folderId: string;
  fileName: string;
  pdfBuffer: Buffer;
  description?: string;
}): Promise<{ id: string; name: string; webViewLink?: string; size?: number; updatedExisting: boolean }> {
  const { accessToken, folderId, fileName, pdfBuffer, description } = params;
  const escapedName = escapeDriveQueryValue(fileName);
  const query = `name='${escapedName}' and '${escapeDriveQueryValue(folderId)}' in parents and trashed=false`;

  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink,size)&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  let existingId: string | null = null;
  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as any;
    if (Array.isArray(searchData.files) && searchData.files.length > 0) {
      existingId = searchData.files[0].id;
    }
  } else if (searchRes.status === 401) {
    const err: any = new Error('Token de Google Drive expirado o no autorizado (HTTP 401).');
    err.status = 401;
    throw err;
  }

  if (existingId) {
    const updateRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=media&fields=id,name,webViewLink,size`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/pdf',
        },
        body: new Uint8Array(pdfBuffer),
      }
    );

    if (!updateRes.ok) {
      const errText = await updateRes.text().catch(() => '');
      const err: any = new Error(`Error actualizando PDF en Google Drive (HTTP ${updateRes.status}): ${errText}`);
      err.status = updateRes.status;
      throw err;
    }

    const updated = (await updateRes.json()) as any;
    return {
      id: updated.id,
      name: updated.name || fileName,
      webViewLink: updated.webViewLink || `https://drive.google.com/file/d/${updated.id}/view`,
      size: Number(updated.size) || pdfBuffer.length,
      updatedExisting: true,
    };
  }

  // Crear nuevo archivo mediante multipart/related
  const boundary = `-------CamarcaSignedPdfBoundary${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  const metadataPart = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({
        name: fileName,
        mimeType: 'application/pdf',
        parents: [folderId],
        description: description || 'Cuenta de Cobro Firmada en PDF ultracomprimido con OCR - CAMARCA S.A.S.',
      }) +
      `\r\n--${boundary}\r\n` +
      `Content-Type: application/pdf\r\n\r\n`,
    'utf-8'
  );
  const closingPart = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
  const bodyBuffer = Buffer.concat([metadataPart, pdfBuffer, closingPart]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(bodyBuffer),
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    const err: any = new Error(`Error subiendo PDF a Google Drive (HTTP ${uploadRes.status}): ${errText}`);
    err.status = uploadRes.status;
    throw err;
  }

  const uploaded = (await uploadRes.json()) as any;
  return {
    id: uploaded.id,
    name: uploaded.name || fileName,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    size: Number(uploaded.size) || pdfBuffer.length,
    updatedExisting: false,
  };
}

/**
 * Descarga los bytes de un archivo almacenado en Google Drive para vista previa o empaquetado ZIP.
 */
export async function downloadFileFromGoogleDriveServer(
  accessToken: string,
  driveFileId: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err: any = new Error(`Error leyendo archivo de Google Drive (HTTP ${res.status}): ${errText}`);
    err.status = res.status;
    throw err;
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const contentType = res.headers.get('content-type') || 'application/pdf';
  return { buffer, contentType };
}
