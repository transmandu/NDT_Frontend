import type { APIRequestContext } from "@playwright/test";
import { USERS, type Role } from "./auth";

/**
 * Llamadas HTTP directas al backend real (fuera del navegador) para preparar
 * datos que serían tediosos/frágiles de crear a través de la UI (p.ej. una
 * sesión de calibración válida requiere instrumento + patrón + procedimiento),
 * y para limpiar lo creado al terminar cada test — no hay DatabaseTransactions
 * aquí como en PHPUnit, así que la limpieza es responsabilidad de cada test.
 */
export const API_BASE = "http://localhost:8080/api";

export async function apiLogin(
  request: APIRequestContext,
  role: Role,
): Promise<string> {
  const { email, password } = USERS[role];
  const res = await request.post(`${API_BASE}/auth/login`, {
    data: { email, password },
  });
  if (!res.ok()) throw new Error(`Login falló para ${role}: ${res.status()}`);
  const body = await res.json();
  return body.token as string;
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

/** Crea una sesión de calibración válida en estado "draft", reutilizando el primer instrumento/patrón/esquema disponibles. */
export async function createDraftSession(
  request: APIRequestContext,
  token: string,
): Promise<number> {
  const [instruments, standards, schemas] = await Promise.all([
    request
      .get(`${API_BASE}/instruments`, { headers: auth(token) })
      .then((r) => r.json()),
    request
      .get(`${API_BASE}/standards`, { headers: auth(token) })
      .then((r) => r.json()),
    request
      .get(`${API_BASE}/calibration/schemas`, { headers: auth(token) })
      .then((r) => r.json()),
  ]);

  const instrument = instruments.data[0];
  const standard =
    standards.data.find(
      (s: { category: string }) => s.category === instrument.category,
    ) ?? standards.data[0];
  // /calibration/schemas responde { schemas: [...] }, no { data: [...] } como el resto.
  const schema =
    schemas.schemas.find(
      (s: { category: string }) => s.category === instrument.category,
    ) ?? schemas.schemas[0];

  const res = await request.post(`${API_BASE}/calibration/sessions`, {
    headers: auth(token),
    data: {
      instrument_id: instrument.id,
      procedure_schema_id: schema.id,
      category: instrument.category,
      ambient_temperature: 22,
      ambient_humidity: 50,
      standard_ids: [standard.id],
    },
  });
  if (!res.ok())
    throw new Error(
      `No se pudo crear sesión draft: ${res.status()} ${await res.text()}`,
    );
  const body = await res.json();
  return body.session.id as number;
}

export async function getSession(
  request: APIRequestContext,
  token: string,
  id: number,
) {
  const res = await request.get(`${API_BASE}/calibration/sessions/${id}`, {
    headers: auth(token),
  });
  return res.json();
}

export async function deleteSession(
  request: APIRequestContext,
  token: string,
  id: number,
) {
  await request.delete(`${API_BASE}/calibration/sessions/${id}`, {
    headers: auth(token),
  });
}

export async function cancelNonconformity(
  request: APIRequestContext,
  token: string,
  ncId: number,
  reason: string,
) {
  await request.post(`${API_BASE}/quality/nc/${ncId}/transitions`, {
    headers: auth(token),
    data: { to: "cancelada", cancellation_reason: reason },
  });
}

/** Buffer con firma real de PDF — Laravel valida `mimes:pdf` por contenido (finfo), no por extensión. */
export function fakePdf(text = "Documento de prueba E2E."): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF`);
}

/**
 * PDF de una página estructuralmente completo (catálogo, página, fuente y tabla
 * xref con offsets reales): a diferencia de fakePdf(), PDF.js puede abrirlo y
 * pintarlo en <canvas> en los tests del visor compartido.
 */
export function validPdf(text = "Documento de prueba E2E"): Buffer {
  const safeText = text
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
  const stream = `BT /F1 22 Tf 60 700 Td (${safeText}) Tj ET`;

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets: number[] = [];
  let length = parts[0].length;

  objects.forEach((body, i) => {
    offsets.push(length);
    const buf = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, "latin1");
    parts.push(buf);
    length += buf.length;
  });

  const xrefOffset = length;
  const xrefRows = [
    "0000000000 65535 f ",
    ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `),
  ];
  const trailer =
    `xref\n0 ${objects.length + 1}\n${xrefRows.join("\n")}\n` +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(Buffer.from(trailer, "latin1"));

  return Buffer.concat(parts);
}

export async function apiCreateFolder(
  request: APIRequestContext,
  token: string,
  payload: {
    name: string;
    parent_id?: number | null;
    visible_to_roles?: string[] | null;
  },
): Promise<number> {
  const res = await request.post(`${API_BASE}/library/folders`, {
    headers: auth(token),
    data: payload,
  });
  if (!res.ok())
    throw new Error(
      `No se pudo crear carpeta: ${res.status()} ${await res.text()}`,
    );
  return (await res.json()).folder.id as number;
}

export async function apiDeleteFolder(
  request: APIRequestContext,
  token: string,
  id: number,
) {
  await request.delete(`${API_BASE}/library/folders/${id}`, {
    headers: auth(token),
  });
}

function crc32(buf: Buffer): number {
  let table = (crc32 as unknown as { table?: Int32Array }).table;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    (crc32 as unknown as { table?: Int32Array }).table = table;
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++)
    c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** ZIP sin compresión (método STORE) con CRC32 real — cero dependencias externas. */
function zipStore(files: Record<string, string>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.from(content, "utf8");
    const crc = crc32(data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    localParts.push(local, data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  const count = Object.keys(files).length;
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/**
 * `.docx` (OOXML) real y estructuralmente válido: `finfo` lo reconoce como
 * `application/vnd.openxmlformats-officedocument.wordprocessingml.document`,
 * pasa `mimes:docx` de Laravel y LibreOffice headless lo abre y convierte a PDF.
 */
export function validDocx(text = "Documento Word E2E"): Buffer {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return zipStore({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:sz w:val="36"/></w:rPr><w:t>${escaped}</w:t></w:r></w:p></w:body></w:document>`,
  });
}

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function apiUploadDocument(
  request: APIRequestContext,
  token: string,
  fields: {
    title: string;
    category_id: number;
    department_id?: number;
    folder_id?: number;
    requires_expiry?: boolean;
    expiration_date?: string;
    fileContent?: Buffer;
    fileName?: string;
    fileMimeType?: string;
  },
): Promise<number> {
  const multipart: Record<string, string> = {
    title: fields.title,
    category_id: String(fields.category_id),
  };
  if (fields.folder_id !== undefined)
    multipart.folder_id = String(fields.folder_id);
  if (fields.requires_expiry) {
    multipart.requires_expiry = "1";
    multipart.expiration_date = fields.expiration_date!;
  }

  // El backend exige department_id activo desde la carga con departamentos;
  // si el test no lo especifica, usamos el primero activo de la API.
  if (fields.department_id !== undefined) {
    multipart.department_id = String(fields.department_id);
  } else {
    const deptRes = await request.get(`${API_BASE}/library/departments-list`, {
      headers: auth(token),
    });
    const departments = (await deptRes.json()).departments as { id: number }[];
    if (!departments?.length)
      throw new Error(
        "No hay departamentos activos para subir el documento E2E.",
      );
    multipart.department_id = String(departments[0].id);
  }
  const res = await request.post(`${API_BASE}/library/upload`, {
    headers: auth(token),
    multipart: {
      ...multipart,
      file: {
        name: fields.fileName ?? "doc.pdf",
        mimeType: fields.fileMimeType ?? "application/pdf",
        buffer: fields.fileContent ?? fakePdf(),
      },
    },
  });
  if (!res.ok())
    throw new Error(
      `No se pudo subir documento: ${res.status()} ${await res.text()}`,
    );
  return (await res.json()).document.id as number;
}

export async function apiDeleteDocument(
  request: APIRequestContext,
  token: string,
  id: number,
) {
  await request.delete(`${API_BASE}/library/documents/${id}`, {
    headers: auth(token),
  });
}

/**
 * Limpieza definitiva para E2E en BD compartida: borra (soft-delete, revoca links)
 * y luego purga (borra físicamente documento, links, versiones, archivos y previews
 * de LibreOffice cacheados). No deja documentos trashed ni archivos huérfanos.
 */
export async function apiPurgeDocument(
  request: APIRequestContext,
  token: string,
  id: number,
) {
  await apiDeleteDocument(request, token, id).catch(() => {});
  await request
    .delete(`${API_BASE}/library/documents/${id}/purge`, {
      headers: auth(token),
    })
    .catch(() => {});
}

export async function apiListCategories(
  request: APIRequestContext,
  token: string,
) {
  const res = await request.get(`${API_BASE}/library/categories-list`, {
    headers: auth(token),
  });
  return (await res.json()).categories as { id: number; name: string }[];
}

export async function apiCreateShareRequest(
  request: APIRequestContext,
  token: string,
  payload: {
    document_id: number;
    shared_with_name: string;
    reason: string;
    expires_in_hours?: number;
  },
) {
  const res = await request.post(`${API_BASE}/library/share-requests`, {
    headers: auth(token),
    data: { expires_in_hours: 48, read_only: true, ...payload },
  });
  return res;
}
