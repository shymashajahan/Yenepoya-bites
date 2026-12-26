(function () {
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem("theme"); } catch (e) { return null; } };
  if (read() === "dark") root.classList.add("dark");

  window.sendMessage = function (event) {
    event.preventDefault();
    const fields = event.target.querySelectorAll("input, textarea");
    const [name, email, subject, message] = [...fields].map(f => f.value.trim());
    const body = `${message}\n\nFrom: ${name} (${email})`;
    location.href = "mailto:canteen@college.edu?subject=" + encodeURIComponent(subject) +
      "&body=" + encodeURIComponent(body);
  };

  const header = document.querySelector("header");
  if (header) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "theme-toggle";
    const label = () => toggle.textContent = root.classList.contains("dark") ? "Light mode" : "Dark mode";
    toggle.onclick = () => {
      const dark = root.classList.toggle("dark");
      try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch (e) {}
      label();
    };
    label();
    header.appendChild(toggle);
  }

  const buttons = document.querySelector(".category-buttons");
  if (buttons) {
    const search = document.createElement("input");
    search.type = "search";
    search.className = "food-search";
    search.placeholder = "Search food, e.g. dosa";
    search.setAttribute("aria-label", "Search food");
    const empty = document.createElement("p");
    empty.textContent = "No food matches. Try another name or tap All.";
    empty.className = "no-match";
    empty.hidden = true;
    buttons.before(search);
    buttons.after(empty);
    const update = () => {
      const q = search.value.trim().toLowerCase();
      const cards = [...document.querySelectorAll(".food-grid .food-card")];
      cards.forEach(c => c.classList.toggle("search-hidden",
        !c.querySelector("h3").textContent.toLowerCase().includes(q)));
      empty.hidden = cards.some(c => c.offsetParent !== null);
    };
    search.addEventListener("input", update);
    buttons.addEventListener("click", () => setTimeout(update));
  }

  document.querySelectorAll("input.food-quantity").forEach(input => {
    const row = document.createElement("div");
    row.className = "stepper";
    input.before(row);
    const make = (text, step, word) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.setAttribute("aria-label", word + " " + input.dataset.name);
      b.onclick = () => {
        const next = (parseInt(input.value) || 0) + step;
        input.value = Math.max(0, Math.min(Number(input.max) || 10, next));
        input.dispatchEvent(new Event("change"));
      };
      return b;
    };
    row.append(make("−", -1, "Remove one"), input, make("+", 1, "Add one"));
  });
})();
