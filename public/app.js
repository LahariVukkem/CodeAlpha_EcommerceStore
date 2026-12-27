const view = document.getElementById('view');
let cart = JSON.parse(localStorage.getItem('cart') || '{}');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function api(url, body) {
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('token') || '') };
  const r = await fetch('/api' + url, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}

function save() {
  localStorage.setItem('cart', JSON.stringify(cart));
  document.getElementById('count').textContent = Object.values(cart).reduce((a, b) => a + b, 0);
  const name = localStorage.getItem('name');
  document.getElementById('account').textContent = name ? `Logout (${name})` : 'Login';
}

window.add = id => { cart[id] = Math.min((cart[id] || 0) + 1, 20); save(); };
window.remove = id => { delete cart[id]; save(); render(); };

async function render() {
  const [page, id] = location.hash.slice(1).split('/');
  try {
    if (page === 'product') {
      const p = await api('/products/' + id);
      view.innerHTML = `<div class="card"><div class="icon">${esc(p.icon)}</div><h2>${esc(p.name)}</h2><p>${esc(p.description)}</p><h3>₹${p.price}</h3><button onclick="add(${p.id})">Add to cart</button></div>`;
    } else if (page === 'cart') {
      const items = (await api('/products')).filter(p => cart[p.id]);
      if (!items.length) { view.innerHTML = '<h2>Your cart is empty</h2>'; return; }
      const total = items.reduce((s, p) => s + p.price * cart[p.id], 0);
      view.innerHTML = '<h2>Your cart</h2>' +
        items.map(p => `<div class="card">${esc(p.icon)} ${esc(p.name)} × ${cart[p.id]} = ₹${p.price * cart[p.id]} <button onclick="remove(${p.id})">Remove</button></div>`).join('') +
        `<h3>Total: ₹${total}</h3><form id="checkout"><input name="address" placeholder="Delivery address" required><button>Place order</button></form>`;
    } else if (page === 'orders') {
      const orders = await api('/orders');
      view.innerHTML = '<h2>My orders</h2>' + (orders.map(o => `<div class="card">Order #${o.id}: ₹${o.total}<br>${esc(o.address)}<br><small>${esc(o.created)} UTC</small></div>`).join('') || 'No orders yet.');
    } else if (page === 'account') {
      if (localStorage.getItem('token')) {
        localStorage.removeItem('token');
        localStorage.removeItem('name');
        save();
      }
      view.innerHTML = `<h2>Login or register</h2><form id="auth"><input name="name" placeholder="Name (register only)"><input name="email" type="email" placeholder="Email" required><input name="password" type="password" placeholder="Password (6+ characters)" required><button value="login">Login</button> <button value="register">Register</button></form>`;
    } else {
      const products = await api('/products');
      view.innerHTML = '<h2>Products</h2><div class="grid">' + products.map(p => `<div class="card"><div class="icon">${esc(p.icon)}</div><h3><a href="#product/${p.id}">${esc(p.name)}</a></h3><p>₹${p.price}</p><button onclick="add(${p.id})">Add to cart</button></div>`).join('') + '</div>';
    }
  } catch (e) {
    view.innerHTML = `<p>${esc(e.message)}. <a href="#account">Login</a></p>`;
  }
}

view.addEventListener('submit', async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  try {
    if (e.target.id === 'auth') {
      const r = await api('/' + e.submitter.value, data);
      localStorage.setItem('token', r.token);
      localStorage.setItem('name', r.name);
      save();
      location.hash = '';
    } else {
      const r = await api('/orders', {
        address: data.address,
        items: Object.entries(cart).map(([id, qty]) => ({ id: Number(id), qty }))
      });
      cart = {};
      save();
      alert(`Order #${r.id} placed. Total ₹${r.total}`);
      location.hash = 'orders';
    }
  } catch (err) {
    alert(err.message);
  }
});

window.addEventListener('hashchange', render);
save();
render();
