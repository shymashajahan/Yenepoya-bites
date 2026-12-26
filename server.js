const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const { DatabaseSync } = require("node:sqlite");

const db = new DatabaseSync(process.env.DB_PATH || "canteen.db");
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT, salt TEXT, hash TEXT, role TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user_id TEXT, items TEXT, total INTEGER,
  pickup TEXT, payment TEXT, status TEXT DEFAULT 'Placed', created TEXT DEFAULT CURRENT_TIMESTAMP);`);

try { db.exec("ALTER TABLE orders ADD COLUMN token INTEGER"); } catch {}
db.exec("CREATE TABLE IF NOT EXISTS soldout(name TEXT PRIMARY KEY)");
const soldOut = () => db.prepare("SELECT name FROM soldout").all().map(r => r.name);

// The menu lives in the database. It is filled from menu.html on the first run.
db.exec(`CREATE TABLE IF NOT EXISTS menu(id INTEGER PRIMARY KEY, name TEXT UNIQUE, price INTEGER,
  category TEXT, description TEXT, image TEXT, available INTEGER DEFAULT 1)`);
if (!db.prepare("SELECT 1 FROM menu").get()) {
  const gone = soldOut();
  for (const card of fs.readFileSync(`${__dirname}/public/menu.html`, "utf8").split(/(?=<div class="food-card")/)) {
    const get = re => (card.match(re)?.[1] || "").replace(/\s+/g, " ").trim();
    const add = card.match(/addFood\(\s*'([^']+)'\s*,\s*(\d+)/);
    if (!add) continue;
    db.prepare("INSERT OR IGNORE INTO menu(name,price,category,description,image,available) VALUES(?,?,?,?,?,?)")
      .run(add[1], +add[2], get(/data-category="([^"]+)"/), get(/<p>([\s\S]*?)<\/p>/), get(/<img src="([^"]+)"/), gone.includes(add[1]) ? 0 : 1);
  }
}

try { db.exec("ALTER TABLE users ADD COLUMN must_change INTEGER DEFAULT 0"); } catch {}
const hashOf = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString("hex");
function saveUser(id, name, pw, role) {
  const salt = crypto.randomBytes(16).toString("hex");
  db.prepare("INSERT OR REPLACE INTO users(id,name,salt,hash,role) VALUES(?,?,?,?,?)").run(id, name, salt, hashOf(pw, salt), role);
}
if (process.env.ADMIN_ID && process.env.ADMIN_PASSWORD)
  saveUser(process.env.ADMIN_ID, "Canteen Staff", process.env.ADMIN_PASSWORD, "admin");

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "400kb" }));
app.use(express.static(`${__dirname}/public`));

const token = req => /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || "")?.[1] || "";
const userOf = req => db.prepare(`SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id=s.user_id
  WHERE s.token=? AND s.expires>?`).get(token(req), Date.now());
const auth = role => (req, res, next) => {
  req.user = userOf(req);
  if (!req.user) return res.status(401).json({ error: "Please sign in." });
  if (role && req.user.role !== role) return res.status(403).json({ error: "Staff only." });
  next();
};
function startSession(res, id) {
  const t = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(t, id, Date.now() + 864e5);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${secure}`);
}
const bad = (res, error, code = 400) => res.status(code).json({ error });

const tries = new Map();
app.use(["/api/login", "/api/register", "/api/password"], (req, res, next) => {
  const now = Date.now(), t = tries.get(req.ip);
  const entry = t && t.until > now ? t : { n: 0, until: now + 600000 };
  tries.set(req.ip, entry);
  if (++entry.n > 30) return bad(res, "Too many attempts. Try again in 10 minutes.", 429);
  next();
});

app.post("/api/register", (req, res) => {
  const { id = "", name = "", password = "" } = req.body || {};
  if (!/^[A-Za-z0-9]{3,20}$/.test(id)) return bad(res, "Campus ID must be 3 to 20 letters or numbers.");
  if (!String(name).trim() || !password) return bad(res, "Enter your name and a password.");
  if (String(password).length < 6) return bad(res, "The password needs 6 or more characters.");
  if (db.prepare("SELECT 1 FROM users WHERE id=?").get(id)) return bad(res, "This Campus ID is already registered.");
  saveUser(id, String(name).trim().slice(0, 60), String(password), "student");
  startSession(res, id);
  res.json({ id, name });
});
app.post("/api/login", (req, res) => {
  const { id = "", password = "" } = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(String(id));
  if (!u || !crypto.timingSafeEqual(Buffer.from(u.hash), Buffer.from(hashOf(String(password), u.salt)))) {
    return bad(res, "Wrong Campus ID or password.", 401);
  }
  startSession(res, u.id);
  res.json({ id: u.id, name: u.name, role: u.role, mustChange: !!u.must_change });
});
app.post("/api/logout", (req, res) => {
  db.prepare("DELETE FROM sessions WHERE token=?").run(token(req));
  res.setHeader("Set-Cookie", "sid=; Path=/; Max-Age=0");
  res.json({});
});
app.get("/api/me", auth(), (req, res) => res.json(req.user));

app.post("/api/orders", auth(), (req, res) => {
  if (db.prepare("SELECT must_change FROM users WHERE id=?").get(req.user.id).must_change)
    return bad(res, "Change your temporary password on the Profile page first.", 403);
  const { items, pickupDate = "", pickupTime = "", payment = "" } = req.body || {};
  if (!Array.isArray(items) || !items.length || items.length > 30) return bad(res, "Select some food first.");
  const find = db.prepare("SELECT * FROM menu WHERE name=?");
  if (!items.every(i => i && find.get(String(i.name)) && Number.isInteger(i.quantity) && i.quantity > 0 && i.quantity <= 10))
    return bad(res, "An item or quantity is not valid. Clear your cart and try again.");
  if (!/^\d{4}-\d\d-\d\d$/.test(pickupDate) || !/^\d\d:\d\d/.test(pickupTime)) return bad(res, "Choose a pickup date and time.");
  const gone = items.find(i => !find.get(i.name).available);
  if (gone) return bad(res, `${gone.name} is sold out. Please remove it.`);
  // Token numbers start again at 1 for each pickup date.
  const next = db.prepare("SELECT COALESCE(MAX(token),0)+1 AS n FROM orders WHERE pickup LIKE ?").get(pickupDate + "%").n;
  const lines = items.map(i => ({ name: i.name, quantity: i.quantity, price: find.get(i.name).price }));
  const total = lines.reduce((s, i) => s + i.price * i.quantity, 5);
  const r = db.prepare("INSERT INTO orders(user_id,items,total,pickup,payment,token) VALUES(?,?,?,?,?,?)")
    .run(req.user.id, JSON.stringify(lines), total, `${pickupDate} ${pickupTime}`, String(payment).slice(0, 20), next);
  res.json({ id: Number(r.lastInsertRowid), total, token: next });
});
app.get("/api/orders", auth(), (req, res) => {
  const rows = req.user.role === "admin"
    ? db.prepare("SELECT * FROM orders ORDER BY id DESC").all()
    : db.prepare("SELECT * FROM orders WHERE user_id=? ORDER BY id DESC").all(req.user.id);
  res.json(rows.map(o => ({ ...o, items: JSON.parse(o.items) })));
});
app.patch("/api/orders/:id", auth("admin"), (req, res) => {
  const { status } = req.body || {};
  if (!["Placed", "Preparing", "Ready", "Collected", "Cancelled"].includes(status)) return bad(res, "Unknown status.");
  db.prepare("UPDATE orders SET status=? WHERE id=?").run(status, req.params.id);
  res.json({});
});

app.get("/api/menu", (req, res) => res.json(db.prepare("SELECT * FROM menu ORDER BY category, name").all()));
app.post("/api/menu", auth("admin"), (req, res) => {
  const { id, name = "", price, category, description = "", image = "", available } = req.body || {};
  if (!/^[A-Za-z0-9 &()-]{2,40}$/.test(name)) return bad(res, "Name: 2 to 40 letters, numbers or spaces.");
  if (!Number.isInteger(price) || price < 1 || price > 5000) return bad(res, "Price must be a whole number from 1 to 5000.");
  if (!["breakfast", "lunch", "snacks", "beverages"].includes(category)) return bad(res, "Choose a category.");
  const row = [name.trim(), price, category, String(description).slice(0, 200), String(image), available ? 1 : 0];
  try {
    if (id) db.prepare("UPDATE menu SET name=?,price=?,category=?,description=?,image=?,available=? WHERE id=?").run(...row, id);
    else db.prepare("INSERT INTO menu(name,price,category,description,image,available) VALUES(?,?,?,?,?,?)").run(...row);
  } catch { return bad(res, "An item with this name already exists."); }
  res.json({});
});
app.delete("/api/menu/:id", auth("admin"), (req, res) => {
  db.prepare("DELETE FROM menu WHERE id=?").run(req.params.id);
  res.json({});
});

app.put("/api/password", auth("student"), (req, res) => {
  const { current = "", next = "" } = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  if (!crypto.timingSafeEqual(Buffer.from(u.hash), Buffer.from(hashOf(String(current), u.salt))))
    return bad(res, "Your current password is wrong.");
  if (String(next).length < 6 || next === current) return bad(res, "Choose a different password with 6 or more characters.");
  saveUser(u.id, u.name, String(next), u.role);
  // Sign out every other device.
  db.prepare("DELETE FROM sessions WHERE user_id=? AND token<>?").run(u.id, token(req));
  res.json({});
});

app.post("/api/reset", auth("admin"), (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND role='student'").get(String(req.body?.id || ""));
  if (!u) return bad(res, "No student has this Campus ID.");
  const temp = "Yb" + crypto.randomInt(10000000, 99999999);
  saveUser(u.id, u.name, temp, u.role);
  db.prepare("UPDATE users SET must_change=1 WHERE id=?").run(u.id);
  db.prepare("DELETE FROM sessions WHERE user_id=?").run(u.id);
  res.json({ name: u.name, temp });
});

db.exec(`CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, user_id TEXT, subject TEXT, message TEXT,
  reply TEXT DEFAULT '', created TEXT DEFAULT CURRENT_TIMESTAMP)`);
app.post("/api/messages", auth("student"), (req, res) => {
  const subject = String(req.body?.subject || "").trim().slice(0, 100), message = String(req.body?.message || "").trim().slice(0, 1000);
  if (!subject || !message) return bad(res, "Enter a subject and a message.");
  db.prepare("INSERT INTO messages(user_id,subject,message) VALUES(?,?,?)").run(req.user.id, subject, message);
  res.json({});
});
app.get("/api/messages", auth(), (req, res) => res.json(req.user.role === "admin"
  ? db.prepare("SELECT * FROM messages ORDER BY id DESC").all()
  : db.prepare("SELECT * FROM messages WHERE user_id=? ORDER BY id DESC").all(req.user.id)));
app.patch("/api/messages/:id", auth("admin"), (req, res) => {
  db.prepare("UPDATE messages SET reply=? WHERE id=?").run(String(req.body?.reply || "").trim().slice(0, 1000), req.params.id);
  res.json({});
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Canteen running on http://localhost:${port}`));
