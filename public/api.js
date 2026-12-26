async function api(path, method = "GET", body) {
  const r = await fetch("/api/" + path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
const $ = id => document.getElementById(id);

function saveStudent(user) {
  saveStudent(user);
  localStorage.setItem("studentName", user.name);
}

function saveStudent(user) {
  localStorage.setItem("studentId", user.id);
  localStorage.setItem("studentName", user.name);
}

// Home page sign in / sign up now use the server.
document.addEventListener("submit", async e => {
  const up = e.target.id === "signupForm";
  if (!up && e.target.id !== "signinForm") return;
  e.preventDefault();
  e.stopImmediatePropagation();
  try {
    if (up && $("signupPassword").value !== $("confirmPassword").value) throw new Error("Passwords do not match.");
    const user = await api(up ? "register" : "login", "POST", up
      ? { id: $("signupCampusId").value.trim(), name: $("signupName").value, password: $("signupPassword").value }
      : { id: $("loginCampusId").value.trim(), password: $("loginPassword").value });
    localStorage.setItem("yenepoyaLoggedIn", "true");
    localStorage.setItem("yenepoyaUserName", user.name);
    saveStudent(user);
    location.href = user.role === "admin" ? "admin.html" : user.mustChange ? "profile.html" : "index.html";
  } catch (err) { showMessage(err.message, "error"); }
}, true);

addEventListener("DOMContentLoaded", () => {
  if ($("loginOverlay")) {
    const local = window.logout;
    window.logout = async () => { await api("logout", "POST"); localStorage.removeItem("studentId"); localStorage.removeItem("studentName"); localStorage.removeItem("studentId"); localStorage.removeItem("studentName"); local(); };
    api("me").then(saveStudent).catch(() => { if (localStorage.getItem("yenepoyaLoggedIn")) local(); });
  }
  if ($("pickupDate")) window.placeOrder = async () => {
    try {
      await api("orders", "POST", { items: selectedItems, pickupDate: $("pickupDate").value,
        pickupTime: $("pickupTime").value, payment: document.querySelector('input[name="payment"]:checked')?.value });
      localStorage.removeItem("cart");
      location.href = "orders.html";
    } catch (err) { alert(err.message); }
  };
});

// Remove plain-text accounts saved by the old version.
Object.keys(localStorage).filter(k => k.startsWith("yenepoyaAccount_")).forEach(k => localStorage.removeItem(k));

// Menu and Pre-Order show the food that staff manage.
addEventListener("DOMContentLoaded", async () => {
  const grid = document.querySelector(".food-grid"), picker = document.querySelector(".food-selection");
  if (!grid && !picker) return;
  const menu = await api("menu").catch(() => null);
  if (!menu) return;
  const el = (tag, cls, text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  (grid || picker).replaceChildren(...menu.map(f => {
    const card = el("div", "food-card"), info = el("div", "food-info");
    card.dataset.category = f.category;
    if (grid) {
      const pic = el("div", "food-image"), img = el("img", "");
      img.src = f.image; img.alt = f.name; pic.append(img);
      const bottom = el("div", "food-bottom"), add = el("button", "add-btn", f.available ? "+ Add" : "Sold out");
      add.disabled = !f.available;
      add.onclick = () => addFood(f.name, f.price, add);
      bottom.append(el("strong", "food-price", "₹" + f.price), add);
      info.append(el("span", "food-category", f.category.toUpperCase()), el("h3", "", f.name), el("p", "", f.description), bottom);
      card.append(pic, info);
    } else {
      const row = el("div", "stepper"), input = el("input", "food-quantity");
      Object.assign(input, { type: "number", value: 0, min: 0, max: 10, disabled: !f.available, onchange: () => updateOrder() });
      input.dataset.name = f.name; input.dataset.price = f.price;
      const step = (text, n) => {
        const b = el("button", "", text); b.type = "button"; b.disabled = !f.available;
        b.onclick = () => { input.value = Math.max(0, Math.min(10, (+input.value || 0) + n)); updateOrder(); };
        return b;
      };
      row.append(step("−", -1), input, step("+", 1));
      card.append(el("h3", "", f.name + (f.available ? "" : " (sold out)")), el("div", "food-price", "₹" + f.price), row);
    }
    return card;
  }));
  if (picker) {
    loadCartIntoOrder();
    picker.querySelectorAll(".food-quantity").forEach(i => {
      const f = menu.find(x => x.name === i.dataset.name);
      i.dataset.price = f.price;
      if (!f.available) i.value = 0;
    });
    updateOrder();
    enhancePreorder(picker);
  }
});

// Change password section on the Profile page.
addEventListener("DOMContentLoaded", () => {
  const profile = document.querySelector(".profile-card");
  if (!profile) return;
  const box = document.createElement("form");
  box.className = "profile-card";
  box.style.marginTop = "24px";
  box.innerHTML = `<h2>Change password</h2>
    <label>Current password<input type="password" name="current" autocomplete="current-password" required></label>
    <label>New password<input type="password" name="next" autocomplete="new-password" minlength="6" required></label>
    <label>Confirm new password<input type="password" name="again" autocomplete="new-password" required></label>
    <p>Use 6 or more characters.</p>
    <p role="status"></p><button class="save-btn">Change password</button>`;
  box.onsubmit = async e => {
    e.preventDefault();
    const { current, next, again } = box.elements, note = box.querySelector("p");
    try {
      if (next.value !== again.value) throw new Error("The new passwords do not match.");
      await api("password", "PUT", { current: current.value, next: next.value });
      box.reset();
      note.textContent = "Password changed.";
    } catch (err) { note.textContent = err.message; }
  };
  profile.after(box);
});

// Forgot password: staff check the student's ID card, then reset it.
addEventListener("DOMContentLoaded", () => {
  const form = $("signinForm");
  if (!form) return;
  const link = Object.assign(document.createElement("button"), { type: "button", textContent: "Forgot password?" });
  link.style.cssText = "display:block;margin:12px auto 0;border:0;background:none;color:#3d8b1e;cursor:pointer;text-decoration:underline";
  link.onclick = () => showMessage("Show your college ID card at the canteen counter. Staff will give you a temporary password.", "success");
  form.append(link);
});

// Pre-Order extras: search, filters, reorder, quick pickup and a total bar.
function enhancePreorder(picker) {
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const cards = [...picker.querySelectorAll(".food-card")];
  const inputs = [...picker.querySelectorAll(".food-quantity")];
  const tools = el("div", { className: "tools" });
  const search = el("input", { type: "search", placeholder: "Search food", ariaLabel: "Search food" });
  let category = "all";
  const filter = () => cards.forEach(c => c.classList.toggle("search-hidden",
    !(c.querySelector("h3").textContent.toLowerCase().includes(search.value.trim().toLowerCase())
      && (category === "all" || c.dataset.category === category))));
  search.oninput = filter;
  const chips = ["all", "breakfast", "lunch", "snacks", "beverages"].map(name => {
    const b = el("button", { type: "button", textContent: name[0].toUpperCase() + name.slice(1), className: name === "all" ? "chip on" : "chip" });
    b.onclick = () => { category = name; chips.forEach(x => x.classList.toggle("on", x === b)); filter(); };
    return b;
  });
  const repeat = el("button", { type: "button", className: "chip", textContent: "Repeat my last order" });
  repeat.onclick = async () => {
    try {
      const last = (await api("orders"))[0];
      if (!last) return alert("You have no earlier order.");
      const missed = last.items.filter(item => {
        const input = inputs.find(i => i.dataset.name === item.name && !i.disabled);
        if (input) input.value = item.quantity;
        return !input;
      });
      updateOrder();
      if (missed.length) alert("Not available now: " + missed.map(i => i.name).join(", "));
    } catch (e) { alert(e.message); }
  };
  const clear = el("button", { type: "button", className: "chip", textContent: "Clear selection" });
  clear.onclick = () => { inputs.forEach(i => i.value = 0); cartItemsWithoutQuantityControl = []; localStorage.removeItem("cart"); updateOrder(); };
  tools.append(search, ...chips, repeat, clear);
  picker.before(tools);

  // Picks the first pickup slot at least 20 minutes from now.
  const soon = el("button", { type: "button", className: "chip", textContent: "Earliest pickup today" });
  soon.onclick = () => {
    const now = new Date(), target = now.getHours() * 60 + now.getMinutes() + 20;
    const slot = [...$("pickupTime").options].find(o => {
      const m = o.value.match(/(\d+):(\d\d)\s*(AM|PM)?/i);
      if (!m) return false;
      let h = +m[1];
      if (m[3]) h = h % 12 + (m[3].toUpperCase() === "PM" ? 12 : 0);
      return h * 60 + +m[2] >= target;
    });
    if (!slot) return alert("No pickup slots are left today. Choose another date.");
    $("pickupDate").value = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    $("pickupTime").value = slot.value;
  };
  $("pickupTime").closest("label").after(soon);

  const bar = el("button", { type: "button", className: "total-bar" });
  bar.onclick = () => $("pickupDate").scrollIntoView({ behavior: "smooth", block: "center" });
  document.body.append(bar);
  const original = window.updateOrder;
  window.updateOrder = () => {
    original();
    const count = +$("summaryCount").textContent;
    bar.hidden = !count;
    bar.textContent = `${count} item${count === 1 ? "" : "s"}, ${$("summaryTotal").textContent}. Choose pickup time`;
  };
  window.updateOrder();
}

// Contact page: messages go to the staff dashboard and replies show here.
addEventListener("DOMContentLoaded", () => {
  const box = document.querySelector(".contact-form");
  if (!box) return;
  const el = (tag, text = "", cls = "") => Object.assign(document.createElement(tag), { textContent: text, className: cls });
  const mine = el("div", "", "contact-form"), faq = el("div", "", "contact-form");
  const load = async () => {
    try {
      const list = await api("messages");
      mine.replaceChildren(el("h2", "Your messages"), ...(list.length ? list.map(m => {
        const d = el("div", "", "history-item");
        d.append(el("strong", m.subject), el("p", m.message), el("p", m.reply ? "Canteen reply: " + m.reply : "Waiting for a reply."));
        return d;
      }) : [el("p", "No messages yet.")]));
    } catch (e) { mine.replaceChildren(el("p", e.message)); }
  };
  window.sendMessage = async event => {
    event.preventDefault();
    const [, , subject, message] = [...event.target.querySelectorAll("input, textarea")];
    try {
      await api("messages", "POST", { subject: subject.value, message: message.value });
      subject.value = message.value = "";
      alert("Message sent to the canteen.");
      load();
    } catch (e) { alert(e.message); }
  };
  api("me").then(u => {
    const [name, email] = box.querySelectorAll("input");
    name.value = u.name; email.value = u.id + "@yenepoya.edu.in";
    name.readOnly = email.readOnly = true;
  }).catch(() => {});
  faq.append(el("h2", "Common questions"), ...[
    ["How do I order?", "Open Pre-Order, choose food, a pickup date and time, then place the order."],
    ["How do I know my food is ready?", "Keep My Orders open. A green message shows your token number."],
    ["I forgot my password.", "Show your college ID card at the counter for a temporary password."],
    ["Can I cancel an order?", "Send a message here or speak to staff at the counter."]
  ].map(([q, a]) => { const d = el("details"); d.append(el("summary", q), el("p", a)); return d; }));
  box.after(mine, faq);
  load();
});
