const API = "https://api.nitrado.net";
const ALLOWED_ORIGIN = "https://eanose2-blip.github.io";

function send(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
function originAllowed(req) {
  const origin = req.headers.origin || "";
  return origin === ALLOWED_ORIGIN || origin === "http://localhost:3000";
}
function cleanPath(value) {
  if (typeof value !== "string" || !value.trim() || value.includes("..") || value.includes("\\")) {
    throw new Error("Ruta de archivo no válida.");
  }
  return value.replace(/^\/+/, "").trim();
}
async function nitrado(path, method = "GET", body) {
  const response = await fetch(API + path, {
    method,
    headers: {
      Authorization: "Bearer " + process.env.NITRADO_TOKEN,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!response.ok) {
    throw new Error(data?.message || data?.error || ("Nitrado respondió HTTP " + response.status));
  }
  return data;
}
const dataOf = value => value && value.data ? value.data : value;

module.exports = async (req, res) => {
  res.setHeader("Vary", "Origin");
  if (originAllowed(req)) {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Panel-Password");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!originAllowed(req)) return send(res, 403, { ok: false, error: "Origen no autorizado." });
  if (!process.env.NITRADO_TOKEN || !process.env.NITRADO_SERVICE_ID || !process.env.PANEL_PASSWORD) {
    return send(res, 503, { ok: false, error: "Faltan variables de entorno en el backend." });
  }
  if (req.headers["x-panel-password"] !== process.env.PANEL_PASSWORD) {
    return send(res, 401, { ok: false, error: "Contraseña del panel incorrecta." });
  }

  const id = encodeURIComponent(process.env.NITRADO_SERVICE_ID);
  try {
    if (req.method === "GET") {
      const action = req.query.action || "";
      if (action === "status") {
        const result = await nitrado(`/services/${id}/gameservers`);
        return send(res, 200, { ok: true, data: dataOf(result) });
      }
      if (action === "bookmarks") {
        const result = await nitrado(`/services/${id}/gameservers/file_server/bookmarks`);
        return send(res, 200, { ok: true, data: dataOf(result) });
      }
      if (action === "files") {
        const dir = cleanPath(req.query.dir || "/");
        const result = await nitrado(`/services/${id}/gameservers/file_server/list?dir=${encodeURIComponent(dir)}`);
        return send(res, 200, { ok: true, data: dataOf(result) });
      }
      if (action === "read") {
        const file = cleanPath(req.query.file || "");
        const result = await nitrado(`/services/${id}/gameservers/file_server/download?file=${encodeURIComponent(file)}`);
        const token = dataOf(result).token;
        if (!token?.url || !token?.token) throw new Error("Nitrado no devolvió un token de descarga.");
        const url = new URL(token.url);
        url.searchParams.set("token", token.token);
        const download = await fetch(url);
        if (!download.ok) throw new Error("No se pudo descargar el archivo desde Nitrado.");
        const content = await download.text();
        if (content.length > 900000) throw new Error("El archivo supera el límite de lectura del panel.");
        return send(res, 200, { ok: true, file, content });
      }
      return send(res, 400, { ok: false, error: "Acción GET desconocida." });
    }

    if (req.method === "POST") {
      const body = req.body || {};
      if (body.action === "upload") {
        const file = cleanPath(body.file || "");
        const parts = file.split("/");
        const name = parts.pop();
        const dir = parts.join("/");
        if (!/^(Game\.ini|GameUserSettings\.ini)(\.bak)?$/i.test(name)) {
          throw new Error("Solo se permite subir Game.ini, GameUserSettings.ini o sus copias .bak.");
        }
        if (typeof body.content !== "string" || body.content.length > 900000) {
          throw new Error("Contenido vacío o demasiado grande.");
        }
        const ticketResponse = await nitrado(`/services/${id}/gameservers/file_server/upload`, "POST", { path: dir, file: name });
        const ticket = dataOf(ticketResponse).token;
        if (!ticket?.url || !ticket?.token) throw new Error("Nitrado no devolvió un token de subida.");
        const upload = await fetch(ticket.url, {
          method: "POST",
          headers: { "content-type": "application/binary", token: ticket.token },
          body: body.content
        });
        const uploadText = await upload.text();
        if (!upload.ok) throw new Error("Falló la subida del archivo: " + uploadText.slice(0, 250));
        return send(res, 200, { ok: true, message: "Archivo enviado a Nitrado.", file });
      }
      if (body.action === "restart") {
        const result = await nitrado(`/services/${id}/gameservers/restart`, "POST", {});
        return send(res, 200, { ok: true, data: dataOf(result), message: "Solicitud de reinicio enviada a Nitrado." });
      }
      return send(res, 400, { ok: false, error: "Acción POST desconocida." });
    }
    return send(res, 405, { ok: false, error: "Método no permitido." });
  } catch (error) {
    return send(res, 502, { ok: false, error: error.message || "Error desconocido de Nitrado." });
  }
};
