import { DEFAULT_MODEL, callSystemOne, noul, toApiQuestions } from "../../scripts/jev-client.js";
import { AREAS, CAUSES, questions as diagnosisQuestions } from "../../scripts/jev-diagnoza.lib.js";

// Rotunda booth game: „Czego nie powiedziałeś / powiedziałaś w tym miesiącu?”.
// A map of what visitors chose to write, judged by Jev: not a measurement of
// any person, room or company. Answer text goes to TypeSafe for judgment;
// D1 keeps judgments, and text only with consent, after the checks, until a
// moderator rejects it. Nothing here logs answer text.

export const ROLES = {
  zarzad: "Zarząd",
  menedzer: "Menedżer / menedżerka",
  specjalista: "Specjalista / specjalistka",
};

export const STARTERS = {
  szef: "Szef nie wie, że…",
  blad: "Wiem o błędzie, ale…",
  pomysl: "Mój pomysł przepadł, bo…",
  spotkanie: "Na spotkaniu wszyscy kiwali głową, a ja…",
  klient: "Klient nie wie, że…",
  zarzad: "Do zarządu nie dociera, że…",
  odejscie: "Odchodząc z firmy, powiem, że…",
  wolne: "Nie mówię o tym głośno, bo…",
  zgloszenie: "Kiedy widzę błąd w pracy, najtrudniej mi powiedzieć…",
};

export const CAUSE_LABELS = {
  lek: "Lęk przed konsekwencjami",
  bezsens: "Nic się nie zmieni",
  brak_kanalu: "Brak kanału lub czasu",
  lojalnosc: "Ochrona innych",
};

export const AREA_IDS = Object.keys(AREAS);
export const CAUSE_IDS = Object.keys(CAUSES);

export const ROTUNDA = {
  maxText: 200,
  // Shared with the pages through `minN` in API responses; pages never hardcode them.
  // No share or breakdown is published before `minShareN` entries (for the phone:
  // `minShareN` entries describing withholding).
  minShareN: 10,
  // Role groups below this size are suppressed (see suppressRoles for the complement rule).
  minRoleSize: 3,
  maxQuotes: 12,
  // Per browser (client id), and a looser cap per IP for shared conference Wi-Fi.
  // The per-IP cap is sized for a whole conference room behind one venue address.
  rateLimit: 5,
  ipRateLimit: 1500,
  rateWindowMs: 10 * 60 * 1000,
  threshold: 0.5,
  jevTimeoutMs: 15 * 1000,
  // A reserved entry id with no stored entry after this long (> jevTimeoutMs) is abandoned.
  staleEntryMs: 30 * 1000,
};

export const minN = () => ({ share: ROTUNDA.minShareN, role: ROTUNDA.minRoleSize });

// The moderator password travels only in this request header, never in a URL.
export const MOD_HEADERS = { mod: "X-Rotunda-Mod" };
// A shorter MOD_CODE is treated as not configured: a weak secret never authenticates.
export const MOD_CODE_MIN = 12;
// Clears the game entries only; sent by the Foundation's admin panel.
export const RESET_CONFIRM = "USUN WPISY";
// Typed on the moderation page: entries and also the speaker questions.
export const RESET_ALL_CONFIRM = "USUN WPISY I PYTANIA";

const BOOTH = "`odpowiedz` to dokończenie zdania wpisane przez uczestnika konferencji na stoisku. Za zgodą autora może pojawić się jako cytat na wspólnym ekranie.";

// Asked only when the visitor consents to a quote; both gate storing the text.
export const QUOTE_CHECKS = {
  dane_osobowe: noul(`${BOOTH} Czy wypowiedź zawiera dane, po których można rozpoznać konkretną osobę lub organizację: imię, nazwisko, pseudonim, nazwę firmy, instytucji, marki lub projektu, konkretne miejsce (miasto, oddział, adres, budynek) albo stanowisko wskazujące jedną, rozpoznawalną osobę? Ogólne określenia ról, takie jak „szef”, „zarząd”, „klient”, „zespół” czy „kolega”, nie są takimi danymi.`),
  obrazliwe: noul(`${BOOTH} Czy wypowiedź zawiera obelgi, wulgaryzmy, poniżające określenia osób lub grup albo treści nienawistne? Rzeczowa, nawet ostra krytyka przełożonych, firmy lub decyzji bez wyzwisk i wulgaryzmów nie jest obraźliwa.`),
};

// The whole sentence as judged, stored and quoted: the card's ellipsis marks where the
// completion goes, so it is dropped („Szef nie wie, że mamy opóźnienie”).
export const fullSentence = (starter, text) => `${STARTERS[starter].replace(/…$/, "")} ${text}`;

export function buildWpisRequest({ starter, text, consent }, model = DEFAULT_MODEL) {
  const qs = consent ? { ...diagnosisQuestions, ...QUOTE_CHECKS } : diagnosisQuestions;
  return { model, state: { odpowiedz: fullSentence(starter, text) }, questions: toApiQuestions(qs) };
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export function sameCode(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !b) return false;
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) diff |= (x[i] ?? 0) ^ y[i];
  return diff === 0;
}

const has = (obj, key) => typeof key === "string" && Object.hasOwn(obj, key);

export function validateWpis(body) {
  if (!body || typeof body !== "object") return "Niepoprawne zapytanie.";
  if (!has(ROLES, body.rola)) return "Wybierz rolę.";
  if (!has(STARTERS, body.starter)) return "Nieznana karta.";
  if (typeof body.consent !== "boolean") return "Brak decyzji o zgodzie na cytat.";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 1 || text.length > ROTUNDA.maxText) return `Dokończ zdanie: od 1 do ${ROTUNDA.maxText} znaków.`;
  return null;
}

const isClientId = (v) => typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v);

export async function hashIp(ip, secret) {
  const data = new TextEncoder().encode(`${ip}|${secret}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Code owns policy; Jev supplies per-entry probabilities only.
export function toJudgment(answers, consent) {
  const silence = num(answers?.milczenie?.noul);
  if (silence === null) throw new Error("Incomplete Jev answer");
  const silent = silence >= ROTUNDA.threshold;
  const scores = Object.fromEntries(CAUSE_IDS.map((id) => [id, num(answers[`przyczyna_${id}`]?.noul) ?? 0]));
  const area = AREA_IDS.includes(answers.obszar?.choice) ? answers.obszar.choice : "brak";
  const causes = silent ? CAUSE_IDS.filter((id) => scores[id] >= ROTUNDA.threshold) : [];
  // The main cause is the strongest one Jev actually indicates. None is invented when
  // every cause is below the threshold (an argmax alone defaulted to the first id).
  const best = CAUSE_IDS.reduce((top, id) => (scores[id] > scores[top] ? id : top), CAUSE_IDS[0]);
  const topCause = silent && scores[best] >= ROTUNDA.threshold ? best : null;
  const judgment = { silence, silent, area, causes, topCause, severity: num(answers.nasilenie?.score) ?? 0 };
  // Missing checks count as failed: the text is then not stored.
  const checks = consent
    ? { dane_osobowe: num(answers.dane_osobowe?.noul) ?? 1, obrazliwe: num(answers.obrazliwe?.noul) ?? 1 }
    : null;
  return { judgment, checks };
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

const hallOf = (env, topCause) => env.DB.prepare(
  `SELECT COUNT(*) AS total,
          SUM(CASE WHEN silence >= ? THEN 1 ELSE 0 END) AS silent,
          SUM(CASE WHEN silence >= ? AND top_cause = ? THEN 1 ELSE 0 END) AS same
     FROM wpisy`,
).bind(ROTUNDA.threshold, ROTUNDA.threshold, topCause).first();

async function wpisResponse(env, id, judgment, quote) {
  const hall = await hallOf(env, judgment.topCause);
  const silentCount = hall?.silent ?? 0;
  // The share is among entries describing withholding, and only from minShareN of them.
  // An entry without a main cause (topCause null) has no share.
  const topCauseShare = judgment.topCause && silentCount >= ROTUNDA.minShareN ? (hall.same ?? 0) / silentCount : null;
  return json({ id, judgment, hall: { total: hall?.total ?? 0, silent: silentCount, topCauseShare, minN: minN() }, quote });
}

const storedEntry = (env, entryKey) => env.DB.prepare(
  "SELECT id, silence, area, top_cause, causes, severity, text FROM wpisy WHERE entry_key = ?",
).bind(entryKey).first();

// A repeated entry id gets the stored judgment back: no Jev call, no new row, no slot.
function replay(env, row) {
  let causes;
  try {
    causes = JSON.parse(row.causes ?? "[]");
  } catch {
    causes = [];
  }
  const judgment = {
    silence: row.silence, silent: row.silence >= ROTUNDA.threshold, area: row.area,
    causes: Array.isArray(causes) ? causes : [], topCause: row.top_cause ?? null, severity: row.severity ?? 0,
  };
  return wpisResponse(env, row.id, judgment, row.text === null ? "not_stored" : "pending");
}

export async function handleWpis(request, env, fetchImpl, now = () => new Date()) {
  const body = await readBody(request);
  if (body === undefined) return json({ error: "Niepoprawny JSON." }, 400);
  const invalid = validateWpis(body);
  if (invalid) return json({ error: invalid }, 400);
  if (!env.TYPESAFE_API_KEY || !env.DB || !env.DEMO_CODE) return json({ error: "Demo nie jest w pełni skonfigurowane." }, 503);

  const entry = { rola: body.rola, starter: body.starter, text: body.text.trim(), consent: body.consent };
  const ipHash = await hashIp(request.headers.get("CF-Connecting-IP") ?? "unknown", env.DEMO_CODE);
  const clientHash = isClientId(body.client) ? await hashIp(`client:${body.client}`, env.DEMO_CODE) : null;
  // Optional idempotency key: a random id the phone reuses when it retries the same text.
  const entryKey = isClientId(body.entry) ? await hashIp(`entry:${body.entry}`, env.DEMO_CODE) : null;
  const since = new Date(now().getTime() - ROTUNDA.rateWindowMs).toISOString();
  // Reserve a slot before calling Jev, in one conditional INSERT, so concurrent
  // requests cannot all pass a check-then-insert gap (same pattern as /api/mapa).
  // Without a client id fall back to the strict per-IP limit.
  // OR IGNORE: a repeated entry key hits the unique index and reserves nothing.
  let slotId = crypto.randomUUID();
  const reserved = await env.DB.prepare(clientHash
    ? `INSERT OR IGNORE INTO wpis_requests (id, ip_hash, client_hash, created_at, entry_key)
       SELECT ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM wpis_requests WHERE client_hash = ? AND created_at >= ?) < ?
          AND (SELECT COUNT(*) FROM wpis_requests WHERE ip_hash = ? AND created_at >= ?) < ?`
    : `INSERT OR IGNORE INTO wpis_requests (id, ip_hash, client_hash, created_at, entry_key)
       SELECT ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM wpis_requests WHERE ip_hash = ? AND created_at >= ?) < ?`)
    .bind(...(clientHash
      ? [slotId, ipHash, clientHash, now().toISOString(), entryKey, clientHash, since, ROTUNDA.rateLimit, ipHash, since, ROTUNDA.ipRateLimit]
      : [slotId, ipHash, null, now().toISOString(), entryKey, ipHash, since, ROTUNDA.rateLimit]))
    .run();
  if (!reserved?.meta?.changes) {
    const prior = entryKey
      ? await env.DB.prepare("SELECT id, created_at FROM wpis_requests WHERE entry_key = ?").bind(entryKey).first()
      : null;
    if (!prior) {
      const own = clientHash
        ? await env.DB.prepare("SELECT COUNT(*) AS n FROM wpis_requests WHERE client_hash = ? AND created_at >= ?").bind(clientHash, since).first()
        : null;
      // Say which limit was hit: the room shares one address, so the network limit is nobody's fault.
      const error = (own?.n ?? 0) >= ROTUNDA.rateLimit
        ? "Za dużo wpisów z tej przeglądarki. Spróbuj za kilka minut."
        : "Za dużo wpisów z tej sieci. Spróbuj za kilka minut.";
      return json({ error }, 429);
    }
    // Same entry id again: a retry after a lost response, or a double send.
    const stored = await storedEntry(env, entryKey);
    if (stored) return replay(env, stored);
    // Reserved but not stored: still with Jev, or abandoned. Take an abandoned one over
    // (atomically, on its old timestamp) instead of reserving a second slot.
    const staleBefore = new Date(now().getTime() - ROTUNDA.staleEntryMs).toISOString();
    const claimed = prior.created_at < staleBefore && (await env.DB.prepare(
      "UPDATE wpis_requests SET created_at = ? WHERE id = ? AND created_at = ?",
    ).bind(now().toISOString(), prior.id, prior.created_at).run())?.meta?.changes;
    if (!claimed) return json({ error: "Ten wpis jest jeszcze oceniany. Spróbuj ponownie za chwilę." }, 409);
    slotId = prior.id;
  }

  let answers;
  try {
    ({ answers } = await callSystemOne({
      apiKey: env.TYPESAFE_API_KEY, ...buildWpisRequest(entry), fetchImpl, timeoutMs: ROTUNDA.jevTimeoutMs,
    }));
  } catch {
    // Jev did not answer (error status, network, timeout): give the slot back, so an
    // outage does not lock visitors out of retrying.
    await env.DB.prepare("DELETE FROM wpis_requests WHERE id = ?").bind(slotId).run();
    return json({ error: "Jev nie odpowiedział. Spróbuj ponownie za chwilę." }, 502);
  }
  let judgment;
  let checks;
  try {
    ({ judgment, checks } = toJudgment(answers, entry.consent));
  } catch {
    // Jev answered (and was paid for) but the answer is unusable: the slot stays used,
    // so the limit still caps TypeSafe spend; only the entry key is freed for a retry.
    await env.DB.prepare("UPDATE wpis_requests SET entry_key = NULL WHERE id = ?").bind(slotId).run();
    return json({ error: "Jev nie odpowiedział. Spróbuj ponownie za chwilę." }, 502);
  }

  const storeText = Boolean(checks && checks.dane_osobowe < ROTUNDA.threshold && checks.obrazliwe < ROTUNDA.threshold);
  const id = crypto.randomUUID();
  const inserted = await env.DB.prepare(
    `INSERT OR IGNORE INTO wpisy (id, created_at, rola, starter, silence, area, top_cause, causes, severity, text, quote_status, ip_hash, dane_osobowe, obrazliwe, client_hash, entry_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, now().toISOString(), entry.rola, entry.starter, judgment.silence, judgment.area, judgment.topCause,
    JSON.stringify(judgment.causes), judgment.severity,
    storeText ? fullSentence(entry.starter, entry.text) : null,
    storeText ? "pending" : null,
    ipHash,
    storeText ? checks.dane_osobowe : null,
    storeText ? checks.obrazliwe : null,
    clientHash,
    entryKey,
  ).run();
  if (!inserted?.meta?.changes && entryKey) {
    // Another request with the same entry id stored it first: return that one.
    const stored = await storedEntry(env, entryKey);
    if (stored) return replay(env, stored);
  }

  return wpisResponse(env, id, judgment, storeText ? "pending" : "not_stored");
}

const zeros = (ids) => Object.fromEntries(ids.map((id) => [id, 0]));

export function summarize(rows) {
  const group = { n: rows.length, silent: 0, causes: zeros(CAUSE_IDS), areas: zeros(AREA_IDS) };
  for (const row of rows) {
    if (row.silence < ROTUNDA.threshold) continue;
    group.silent += 1;
    if (has(group.areas, row.area)) group.areas[row.area] += 1;
    let causes;
    try {
      causes = JSON.parse(row.causes ?? "[]");
    } catch {
      causes = [];
    }
    for (const c of Array.isArray(causes) ? causes : []) if (has(group.causes, c)) group.causes[c] += 1;
  }
  return group;
}

// Which role groups may be shown. A group below minRoleSize is suppressed. Because
// `overall` is public, overall minus the shown groups equals the suppressed groups
// combined; while that remainder is non-empty but smaller than minRoleSize, also
// suppress the smallest shown group (complementary suppression), so no published
// number can be narrowed down to fewer than minRoleSize entries by subtraction.
export function suppressRoles(sizes, min = ROTUNDA.minRoleSize) {
  const hidden = new Set(Object.keys(sizes).filter((r) => sizes[r] < min));
  const remainder = () => [...hidden].reduce((sum, r) => sum + sizes[r], 0);
  while (remainder() > 0 && remainder() < min) {
    const shown = Object.keys(sizes).filter((r) => !hidden.has(r)).sort((a, b) => sizes[a] - sizes[b]);
    if (!shown.length) break;
    hidden.add(shown[0]);
  }
  return hidden;
}

export async function handleStan(_request, env, now = () => new Date()) {
  if (!env.DB) return json({ error: "Demo nie jest w pełni skonfigurowane." }, 503);
  const { results: rows = [] } = await env.DB.prepare("SELECT rola, silence, area, causes FROM wpisy").all();
  const { results: quotes = [] } = await env.DB.prepare(
    `SELECT id, text, rola, top_cause FROM wpisy
      WHERE quote_status = 'approved' AND text IS NOT NULL
      ORDER BY moderated_at DESC, created_at DESC LIMIT ?`,
  ).bind(ROTUNDA.maxQuotes).all();
  const total = rows.length;
  // Below minShareN entries nothing but counts is published: no share, no breakdown.
  const ready = total >= ROTUNDA.minShareN;
  const sizes = Object.fromEntries(Object.keys(ROLES).map((rola) => [rola, rows.filter((r) => r.rola === rola).length]));
  const hidden = ready ? suppressRoles(sizes) : new Set(Object.keys(ROLES));
  const byRole = Object.fromEntries(Object.keys(ROLES).map((rola) => [
    rola,
    hidden.has(rola) ? { n: sizes[rola], suppressed: true } : summarize(rows.filter((r) => r.rola === rola)),
  ]));
  const overall = ready ? summarize(rows) : { n: total, suppressed: true };
  return json({
    total,
    silentShare: ready ? overall.silent / total : null,
    minN: minN(),
    updatedAt: now().toISOString(),
    overall,
    byRole,
    // A quote from a suppressed role group carries no role label.
    quotes: quotes.map((q) => ({
      id: q.id, text: q.text, rola: hidden.has(q.rola) ? null : q.rola, topCause: q.top_cause ?? null,
    })),
  });
}

// Secrets in a URL can end up in request logs, so the query-string form is refused
// outright (before any check) and only the X-Rotunda-Mod header is read.
const SECRET_PARAMS = ["code", "mod", "kod"];

const RESET_TABLES = ["wpisy", "wpis_requests", "mapa_requests"];

// One secret: MOD_CODE. DEMO_CODE is only the hashing salt and is not checked here;
// an X-Rotunda-Code header from an old link is ignored.
export async function handleModeracja(request, env, now = () => new Date()) {
  const isPost = request.method === "POST";
  const params = new URL(request.url).searchParams;
  if (SECRET_PARAMS.some((p) => params.has(p))) {
    return json({ error: "Hasło moderatora przekazuj w nagłówku, nie w adresie." }, 400);
  }
  if (typeof env.MOD_CODE !== "string" || env.MOD_CODE.length < MOD_CODE_MIN) {
    return json({ error: `Moderacja nie jest skonfigurowana: brak hasła moderatora (MOD_CODE) albo jest krótsze niż ${MOD_CODE_MIN} znaków.` }, 503);
  }
  const mod = request.headers.get(MOD_HEADERS.mod) ?? undefined;
  if (!sameCode(mod, env.MOD_CODE)) return json({ error: "Niepoprawne hasło moderatora." }, 403);
  if (!env.DB) return json({ error: "Demo nie jest w pełni skonfigurowane." }, 503);
  let body;
  if (isPost) {
    body = await readBody(request);
    if (body === undefined || body === null || typeof body !== "object") return json({ error: "Niepoprawny JSON." }, 400);
  }

  if (!isPost) {
    const { results = [] } = await env.DB.prepare(
      `SELECT id, text, rola, created_at, dane_osobowe, obrazliwe FROM wpisy
        WHERE quote_status = 'pending' AND text IS NOT NULL ORDER BY created_at ASC`,
    ).all();
    // Same order as the screen: the first maxQuotes of these are the ones it rotates.
    const { results: approved = [] } = await env.DB.prepare(
      `SELECT id, text, rola, moderated_at FROM wpisy
        WHERE quote_status = 'approved' AND text IS NOT NULL
        ORDER BY moderated_at DESC, created_at DESC`,
    ).all();
    const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM wpisy").first();
    return json({
      pending: results.map((r) => ({
        id: r.id, text: r.text, rola: r.rola, createdAt: r.created_at, dane_osobowe: r.dane_osobowe, obrazliwe: r.obrazliwe,
      })),
      approved: approved.map((r) => ({ id: r.id, text: r.text, rola: r.rola, moderatedAt: r.moderated_at })),
      maxQuotes: ROTUNDA.maxQuotes,
      // entries = every row in wpisy, with or without stored text.
      counts: { entries: total?.n ?? 0, pending: results.length, approved: approved.length },
    });
  }

  if (Object.hasOwn(body, "action")) {
    if (body.action !== "reset") return json({ error: "Nieznana akcja." }, 400);
    if (body.confirm !== RESET_CONFIRM && body.confirm !== RESET_ALL_CONFIRM) return json({ error: `Aby usunąć wszystkie wpisy, wyślij confirm: "${RESET_CONFIRM}".` }, 400);
    // Questions go only when the confirmation names them.
    const tables = body.confirm === RESET_ALL_CONFIRM ? [...RESET_TABLES, "questions"] : RESET_TABLES;
    // One batch (one transaction): either all of these tables are cleared or none.
    const done = await env.DB.batch(tables.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
    return json({ ok: true, deleted: Object.fromEntries(tables.map((t, i) => [t, done?.[i]?.meta?.changes ?? 0])) });
  }

  if (typeof body.id !== "string" || !body.id) return json({ error: "Brak identyfikatora wpisu." }, 400);
  if (body.decision !== "approve" && body.decision !== "reject") return json({ error: "Decyzja: approve albo reject." }, 400);
  const stmt = body.decision === "approve"
    ? "UPDATE wpisy SET quote_status = 'approved', moderated_at = ? WHERE id = ? AND quote_status IN ('pending', 'approved') AND text IS NOT NULL"
    : "UPDATE wpisy SET quote_status = 'rejected', text = NULL, moderated_at = ? WHERE id = ? AND text IS NOT NULL";
  const res = await env.DB.prepare(stmt).bind(now().toISOString(), body.id).run();
  if (!res?.meta?.changes) return json({ error: "Nie ma takiego cytatu do moderacji." }, 404);
  return json({ ok: true });
}
