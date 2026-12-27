const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(path.join(__dirname, 'store.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, salt TEXT, hash TEXT);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER);
  CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT, price INTEGER, icon TEXT, description TEXT);
  CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user_id INTEGER, address TEXT, total INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS order_items(order_id INTEGER, product_id INTEGER, qty INTEGER, price INTEGER);
`);

if (!db.prepare('SELECT 1 FROM products').get()) {
  const add = db.prepare('INSERT INTO products(name, price, icon, description) VALUES(?,?,?,?)');
  [
    ['Wireless Headphones', 2499, '🎧', 'Over-ear Bluetooth headphones with 30-hour battery.'],
    ['Smart Watch', 3999, '⌚', 'Heart-rate tracking and notifications.'],
    ['Backpack', 1299, '🎒', 'Water-resistant, fits a 15-inch laptop.'],
    ['Coffee Mug', 349, '☕', 'Ceramic mug, 350 ml.'],
    ['Desk Lamp', 899, '💡', 'LED lamp with three brightness levels.'],
    ['Notebook Set', 249, '📓', 'Three ruled A5 notebooks.']
  ].forEach(p => add.run(...p));
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const hashOf = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const fail = (res, code, error) => res.status(code).json({ error });

function login(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token, user_id) VALUES(?,?)').run(token, user.id);
  res.json({ token, name: user.name });
}

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const s = db.prepare('SELECT user_id FROM sessions WHERE token=?').get(token);
  if (!s) return fail(res, 401, 'Please log in');
  req.userId = s.user_id;
  next();
}

app.post('/api/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!name || !email.includes('@') || password.length < 6) {
    return fail(res, 400, 'Enter a name, a valid email and a password of 6+ characters');
  }
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) {
    return fail(res, 409, 'Email already registered');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const r = db.prepare('INSERT INTO users(name,email,salt,hash) VALUES(?,?,?,?)')
    .run(name, email, salt, hashOf(password, salt));
  login(res, { id: Number(r.lastInsertRowid), name });
});

app.post('/api/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u) return fail(res, 401, 'Wrong email or password');
  const a = Buffer.from(u.hash, 'hex');
  const b = Buffer.from(hashOf(password, u.salt), 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return fail(res, 401, 'Wrong email or password');
  }
  login(res, u);
});

app.get('/api/products', (_req, res) => res.json(db.prepare('SELECT * FROM products').all()));

app.get('/api/products/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(Number(req.params.id));
  p ? res.json(p) : fail(res, 404, 'Product not found');
});

app.post('/api/orders', auth, (req, res) => {
  const address = String(req.body.address || '').trim();
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!address || !items.length) return fail(res, 400, 'Cart and address are required');

  const find = db.prepare('SELECT price FROM products WHERE id=?');
  const lines = [];
  for (const i of items) {
    const p = find.get(Number(i?.id));
    if (!p || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 20) {
      return fail(res, 400, 'Invalid cart item');
    }
    lines.push([Number(i.id), i.qty, p.price]);
  }
  const total = lines.reduce((sum, l) => sum + l[1] * l[2], 0);

  db.exec('BEGIN');
  try {
    const id = Number(
      db.prepare('INSERT INTO orders(user_id,address,total) VALUES(?,?,?)')
        .run(req.userId, address, total).lastInsertRowid
    );
    const add = db.prepare('INSERT INTO order_items(order_id,product_id,qty,price) VALUES(?,?,?,?)');
    lines.forEach(l => add.run(id, ...l));
    db.exec('COMMIT');
    res.status(201).json({ id, total });
  } catch {
    db.exec('ROLLBACK');
    fail(res, 500, 'Order failed');
  }
});

app.get('/api/orders', auth, (req, res) =>
  res.json(db.prepare('SELECT id, total, address, created FROM orders WHERE user_id=? ORDER BY id DESC').all(req.userId))
);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Store running on http://localhost:${PORT}`));
