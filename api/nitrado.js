const API = "https://api.nitrado.net";
const ALLOWED_ORIGIN = "https://eanose2-blip.github.io";

const DEFAULT_GUS_PATH = "ShooterGame/Saved/Config/LinuxServer/GameUserSettings.ini";
const DEFAULT_GAME_PATH = "ShooterGame/Saved/Config/LinuxServer/Game.ini";

function send(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function originAllowed(req) {
  const origin = req.headers.origin || "";
  return origin === ALLOWED_ORIGIN || origin === "http://localhost:3000";
}

function cleanPath(val) {
  if (typeof val !== "string" || !val.trim() || val.includes("..") || val.includes("\\")) {
    throw new Error("Ruta de archivo no válida.");
  }
  return val.replace(/^\/+/, "").trim();
}

async function nitrado(path, method = "GET", body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: "Bearer " + process.env.NITRADO_TOKEN,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data?.message || data?.error || `Nitrado respondió HTTP ${res.status}`);
  }
  return data;
}

const dataOf = (val) => (val && val.data ? val.data : val);

async function readIniFromNitrado(id, filePath) {
  const result = await nitrado(
    `/services/${id}/gameservers/file_server/download?file=${encodeURIComponent(filePath)}`
  );
  const token = dataOf(result)?.token;
  if (!token?.url || !token?.token) throw new Error("Nitrado no devolvió token de descarga.");
  const url = new URL(token.url);
  url.searchParams.set("token", token.token);
  const dl = await fetch(url.toString());
  if (!dl.ok) throw new Error("No se pudo descargar el archivo desde Nitrado.");
  const content = await dl.text();
  if (content.length > 900000) throw new Error("El archivo supera el límite de lectura.");
  return content;
}

async function uploadIniToNitrado(id, filePath, content) {
  const parts = filePath.split("/");
  const name = parts.pop();
  const dir = parts.join("/");

  if (!/^(Game\.ini|GameUserSettings\.ini)(\.bak)?$/i.test(name)) {
    throw new Error("Solo se permite subir Game.ini o GameUserSettings.ini.");
  }
  if (typeof content !== "string" || !content.trim() || content.length > 900000) {
    throw new Error("Contenido vacío o demasiado grande.");
  }

  const ticketRes = await nitrado(`/services/${id}/gameservers/file_server/upload`, "POST", {
    path: dir,
    file: name
  });
  const ticket = dataOf(ticketRes)?.token;
  if (!ticket?.url || !ticket?.token) throw new Error("Nitrado no devolvió ticket de subida.");

  const upload = await fetch(ticket.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      token: ticket.token
    },
    body: content
  });
  const uploadText = await upload.text();
  if (!upload.ok) throw new Error(`Falló la subida: ${uploadText.slice(0, 250)}`);
}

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
    return send(res, 503, { ok: false, error: "Faltan variables de entorno en Vercel." });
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

      if (action === "read") {
        const target = req.query.target === "game" ? DEFAULT_GAME_PATH : DEFAULT_GUS_PATH;
        const file = req.query.file ? cleanPath(req.query.file) : target;
        const content = await readIniFromNitrado(id, file);
        return send(res, 200, { ok: true, file, content });
      }

      return send(res, 400, { ok: false, error: "Acción GET desconocida." });
    }

    if (req.method === "POST") {
      const body = req.body || {};

      if (body.action === "upload") {
        const target = body.target === "game" ? DEFAULT_GAME_PATH : DEFAULT_GUS_PATH;
        const file = body.file ? cleanPath(body.file) : target;
        const content = String(body.content || "");
        await uploadIniToNitrado(id, file, content);
        return send(res, 200, { ok: true, message: "Archivo enviado a Nitrado.", file });
      }

      if (body.action === "apply_direct") {
        const gusEntries = body.gusEntries || {};
        const gameEntries = body.gameEntries || {};
        const results = {};

        if (Object.keys(gusEntries).length > 0) {
          let current = "";
          try {
            current = await readIniFromNitrado(id, DEFAULT_GUS_PATH);
          } catch {
            current = "[ServerSettings]\n";
          }
          const merged = mergeSectionKeys(current, "ServerSettings", gusEntries);
          await uploadIniToNitrado(id, DEFAULT_GUS_PATH, merged);
          results.gameUserSettings = DEFAULT_GUS_PATH;
        }

        if (Object.keys(gameEntries).length > 0) {
          let current = "";
          try {
            current = await readIniFromNitrado(id, DEFAULT_GAME_PATH);
          } catch {
            current = "[/Script/ShooterGame.ShooterGameMode]\n";
          }
          const merged = mergeSectionKeys(current, "/Script/ShooterGame.ShooterGameMode", gameEntries);
          await uploadIniToNitrado(id, DEFAULT_GAME_PATH, merged);
          results.gameIni = DEFAULT_GAME_PATH;
        }

        if (body.restart) {
          await nitrado(`/services/${id}/gameservers/restart`, "POST", {});
          results.restarted = true;
        }

        return send(res, 200, { ok: true, message: "Aplicado directo en Nitrado.", results });
      }

      if (body.action === "restart") {
        const result = await nitrado(`/services/${id}/gameservers/restart`, "POST", {});
        return send(res, 200, { ok: true, data: dataOf(result), message: "Reinicio enviado." });
      }

      return send(res, 400, { ok: false, error: "Acción POST desconocida." });
    }

    return send(res, 405, { ok: false, error: "Método no permitido." });
  } catch (err) {
    return send(res, 502, { ok: false, error: err.message || "Error de proxy." });
  }
};

function mergeSectionKeys(rawText, sectionName, entries) {
  const lines = String(rawText || "").replace(/\r\n/g, "\n").split("\n");
  const header = `[${sectionName}]`;
  const remaining = { ...entries };
  const out = [];
  let inSection = false;
  let sectionFound = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      if (inSection) {
        for (const [k, v] of Object.entries(remaining)) {
          out.push(`${k}=${v}`);
          delete remaining[k];
        }
      }
      inSection = trimmed.toLowerCase() === header.toLowerCase();
      if (inSection) sectionFound = true;
      out.push(line);
      continue;
    }

    if (inSection && trimmed && !trimmed.startsWith(";") && trimmed.includes("=")) {
      const eq = trimmed.indexOf("=");
      const key = trimmed.slice(0, eq).trim();
      if (Object.prototype.hasOwnProperty.call(remaining, key)) {
        out.push(`${key}=${remaining[key]}`);
        delete remaining[key];
        continue;
      }
    }
    out.push(line);
  }

  if (!sectionFound) {
    if (out.length && out[out.length - 1].trim() !== "") out.push("");
    out.push(header);
  } else if (inSection) {
    for (const [k, v] of Object.entries(remaining)) {
      out.push(`${k}=${v}`);
      delete remaining[k];
    }
  }

  if (Object.keys(remaining).length > 0) {
    const idx = out.findIndex((l) => l.trim().toLowerCase() === header.toLowerCase());
    const insertLines = Object.entries(remaining).map(([k, v]) => `${k}=${v}`);
    if (idx >= 0) {
      out.splice(idx + 1, 0, ...insertLines);
    } else {
      out.push(...insertLines);
    }
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
