const API_BASE = window.location.port === "5000" ? "" : `http://${window.location.hostname}:5000`;

let currentUser = null;
let allBooks = [];
let cart = [];
let currentPage = 1;
let hasMore = false;
let guestViewedCount = 0;
let toastTimer = null;
let searchTimer = null;

const GENRE_IMAGES = {
  "Fiction": "images/fiction.jpg",
  "Mystery & Thriller": "images/mystery.jpg",
  "Sci-Fi & Fantasy": "images/scifi.jpg",
  "Science & Tech": "images/science.jpg",
  "History & Culture": "images/history.jpg",
  "Biography": "images/biography.jpg",
  "Design & Creativity": "images/design.jpg",
  "Philosophy & Self-Growth": "images/philosophy.jpg"
};

function getBookImage(genre) {
  return GENRE_IMAGES[genre] || "images/fiction.jpg";
}

document.addEventListener("DOMContentLoaded", async () => {
  setupButtons();
  await checkUser();
  await loadGenres();
  await loadBooks(false);
});

async function checkUser() {
  try {
    const res = await fetch(`${API_BASE}/api/me`, { credentials: "include" });
    const data = await res.json();
    currentUser = data.user;
    guestViewedCount = data.guest_viewed_count || 0;

    if (currentUser) {
      document.getElementById("login-link").hidden = true;
      document.getElementById("signup-link").hidden = true;
      document.getElementById("logout-link").hidden = false;
      const greet = document.getElementById("user-greeting");
      greet.textContent = "Hi, " + currentUser.name;
      greet.hidden = false;
      document.getElementById("guest-banner").hidden = true;
      loadCart();
    } else {
      document.getElementById("guest-banner").hidden = false;
      document.getElementById("preview-used").textContent = guestViewedCount;
    }
  } catch (err) {
    showError("Cannot reach Python backend. Make sure python app.py is running.");
  }
}

async function loadGenres() {
  try {
    const res = await fetch(`${API_BASE}/api/genres`, { credentials: "include" });
    if (!res.ok) return;
    const data = await res.json();
    const select = document.getElementById("genre-select");
    select.innerHTML = '<option value="All">All Genres</option>';
    data.genres.forEach((genre) => {
      const opt = document.createElement("option");
      opt.value = genre;
      opt.textContent = genre;
      select.appendChild(opt);
    });
  } catch (err) {
    return;
  }
}

async function loadBooks(loadMore) {
  const search = document.getElementById("search-input").value.trim();
  const genre = document.getElementById("genre-select").value;
  const nextPage = loadMore ? currentPage + 1 : 1;

  try {
    const url = `${API_BASE}/api/books?search=${encodeURIComponent(search)}&genre=${encodeURIComponent(genre)}&page=${nextPage}`;
    const res = await fetch(url, { credentials: "include" });
    const data = await res.json();

    if (res.status === 403) {
      openLoginPopup(data.error);
      return;
    }

    if (!res.ok) {
      showError(data.error || "Could not load books from Supabase.");
      return;
    }

    hideError();
    currentPage = data.page;
    hasMore = data.has_more;
    allBooks = loadMore ? allBooks.concat(data.books) : data.books;

    syncCartWithBooks();
    showBooks();

    const text = document.getElementById("book-count-text");
    if (!currentUser && data.total_books > 12) {
      text.textContent = `Showing ${allBooks.length} free preview books out of ${data.total_books}.`;
      document.getElementById("lock-box-title").textContent = `Want to see all ${data.total_books} books?`;
      document.getElementById("guest-lock-box").hidden = false;
      document.getElementById("load-more-btn").hidden = true;
    } else {
      text.textContent = `Showing ${allBooks.length} of ${data.total_books} books`;
      document.getElementById("guest-lock-box").hidden = true;
      document.getElementById("load-more-btn").hidden = !hasMore;
    }
  } catch (err) {
    showError("Server error while loading books. Make sure python app.py is running.");
  }
}

function showBooks() {
  const grid = document.getElementById("book-grid");
  grid.innerHTML = "";

  if (allBooks.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-box";
    empty.innerHTML = `
      <p class="muted">No books match your search.</p>
      <button type="button" class="btn btn-outline" id="reset-filters-btn">Show All Books</button>
    `;
    empty.querySelector("#reset-filters-btn").addEventListener("click", () => {
      document.getElementById("search-input").value = "";
      document.getElementById("genre-select").value = "All";
      loadBooks(false);
    });
    grid.appendChild(empty);
    return;
  }

  allBooks.forEach((book) => {
    const soldOut = book.stock <= 0;
    const stockClass = soldOut ? "out" : book.stock <= 2 ? "low" : "";
    const stockLabel = soldOut ? "Sold Out" : `${book.stock} in stock`;

    const card = document.createElement("div");
    card.className = "book-card" + (soldOut ? " sold-out" : "");

    card.innerHTML = `
      <div class="book-cover" style="background-color:${book.cover_color}; background-image: linear-gradient(180deg, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.18) 50%, rgba(0,0,0,0.78) 100%), url('${getBookImage(book.genre)}');">
        <span class="genre-tag">${escapeHtml(book.genre)}</span>
        <h3>${escapeHtml(book.title)}</h3>
      </div>
      <div class="book-info">
        <p class="book-author">by ${escapeHtml(book.author)} · ★ ${Number(book.rating).toFixed(1)}</p>
        <span class="stock-badge ${stockClass}">${stockLabel}</span>
        <div class="book-bottom">
          <span class="price">₹${Number(book.price).toFixed(0)}</span>
          <div class="card-actions">
            <button type="button" class="btn btn-outline details-btn">See Details</button>
            <button type="button" class="btn btn-primary add-btn" ${soldOut ? "disabled" : ""}>
              ${soldOut ? "Sold Out" : "Add to Cart"}
            </button>
          </div>
        </div>
      </div>
    `;

    card.querySelector(".book-cover").addEventListener("click", () => openBookDetails(book.id));
    card.querySelector(".details-btn").addEventListener("click", () => openBookDetails(book.id));

    const addBtn = card.querySelector(".add-btn");
    if (!soldOut) {
      addBtn.addEventListener("click", () => addToCart(book));
    }

    grid.appendChild(card);
  });
}

async function openBookDetails(bookId) {
  try {
    const res = await fetch(`${API_BASE}/api/books/${bookId}`, { credentials: "include" });
    const data = await res.json();

    if (res.status === 403) {
      openLoginPopup(data.error);
      return;
    }
    if (!res.ok) {
      showToast(data.error || "Could not load book details.", true);
      return;
    }

    const book = data.book;
    if (!currentUser) {
      document.getElementById("preview-used").textContent = data.guest_viewed_count;
    }

    const soldOut = book.stock <= 0;
    const content = document.getElementById("detail-content");
    content.innerHTML = `
      <div class="detail-cover" style="background-color:${book.cover_color}; background-image: linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.2) 45%, rgba(0,0,0,0.8) 100%), url('${getBookImage(book.genre)}');">
        <span class="genre-tag">${escapeHtml(book.genre)}</span>
        <h2>${escapeHtml(book.title)}</h2>
        <p>by ${escapeHtml(book.author)}</p>
      </div>
      <div class="detail-meta">
        <span><strong>Price:</strong> ₹${Number(book.price).toFixed(0)}</span>
        <span><strong>Rating:</strong> ★ ${Number(book.rating).toFixed(1)}</span>
        <span><strong>Stock:</strong> ${soldOut ? "Sold Out" : book.stock + " left"}</span>
      </div>
      <p class="detail-desc">${escapeHtml(book.description)}</p>
      <div class="btn-row">
        <button type="button" id="detail-add-btn" class="btn btn-outline" ${soldOut ? "disabled" : ""}>
          ${soldOut ? "Sold Out" : "Add to Cart"}
        </button>
        <button type="button" id="detail-buy-btn" class="btn btn-primary" ${soldOut ? "disabled" : ""}>
          ${soldOut ? "Unavailable" : "Buy Now"}
        </button>
      </div>
    `;

    if (!soldOut) {
      document.getElementById("detail-add-btn").addEventListener("click", () => {
        if (addToCart(book)) closeModal("detail-popup");
      });
      document.getElementById("detail-buy-btn").addEventListener("click", () => {
        if (!currentUser) {
          closeModal("detail-popup");
          openLoginPopup("Please log in or create an account to buy books.");
          return;
        }
        if (addToCart(book, true)) {
          closeModal("detail-popup");
          openCheckout();
        }
      });
    }

    openModal("detail-popup");
  } catch (err) {
    showToast("Could not load book details.", true);
  }
}

function loadCart() {
  if (!currentUser) return;
  try {
    const saved = localStorage.getItem("cart_user_" + currentUser.id);
    cart = saved ? JSON.parse(saved) : [];
  } catch (err) {
    cart = [];
  }
  updateCartCount();
}

function saveCart() {
  if (!currentUser) return;
  localStorage.setItem("cart_user_" + currentUser.id, JSON.stringify(cart));
  updateCartCount();
}

function syncCartWithBooks() {
  if (!currentUser || cart.length === 0) return;
  let changed = false;
  cart.forEach((item) => {
    const latest = allBooks.find((b) => b.id === item.id);
    if (latest) {
      item.stock = latest.stock;
      item.price = Number(latest.price);
      if (item.quantity > latest.stock && latest.stock > 0) {
        item.quantity = latest.stock;
        changed = true;
      }
    }
  });
  if (changed) saveCart();
}

function updateCartCount() {
  const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
  document.getElementById("cart-count").textContent = totalQty;
}

function addToCart(book, silent = false) {
  if (!currentUser) {
    openLoginPopup("Please log in or sign up to add books to your cart.");
    return false;
  }

  const found = cart.find((item) => item.id === book.id);
  if (found) {
    if (found.quantity >= book.stock) {
      if (!silent) showToast(`Only ${book.stock} copies of "${book.title}" in stock.`, true);
      return silent;
    }
    found.quantity += 1;
  } else {
    if (book.stock <= 0) {
      showToast(`"${book.title}" is Sold Out.`, true);
      return false;
    }
    cart.push({
      id: book.id,
      title: book.title,
      price: Number(book.price),
      quantity: 1,
      stock: book.stock
    });
  }

  saveCart();
  if (!silent) showToast(`Added "${book.title}" to cart!`);
  return true;
}

function renderCart() {
  syncCartWithBooks();
  const container = document.getElementById("cart-items");
  container.innerHTML = "";

  if (cart.length === 0) {
    container.innerHTML = "<p class='muted' style='padding:12px 0;'>Your cart is empty.</p>";
    document.getElementById("cart-total").textContent = "₹0";
    document.getElementById("checkout-btn").disabled = true;
    document.getElementById("clear-cart-btn").disabled = true;
    return;
  }

  document.getElementById("clear-cart-btn").disabled = false;
  let total = 0;
  let hasUnavailable = false;

  cart.forEach((item) => {
    total += item.price * item.quantity;
    if (item.stock <= 0 || item.quantity > item.stock) hasUnavailable = true;

    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <p class="muted small">₹${item.price} × ${item.quantity}${item.stock <= 0 ? " · Sold Out" : ""}</p>
      </div>
      <div class="cart-item-actions">
        <button type="button" class="btn btn-outline" data-minus="${item.id}" aria-label="Decrease">-</button>
        <button type="button" class="btn btn-outline" data-plus="${item.id}" aria-label="Increase">+</button>
        <button type="button" class="btn btn-danger" data-remove="${item.id}">Remove</button>
      </div>
    `;

    row.querySelector("[data-minus]").addEventListener("click", () => {
      item.quantity -= 1;
      if (item.quantity <= 0) cart = cart.filter((c) => c.id !== item.id);
      saveCart();
      renderCart();
    });

    row.querySelector("[data-plus]").addEventListener("click", () => {
      if (item.quantity < item.stock) {
        item.quantity += 1;
        saveCart();
        renderCart();
      } else {
        showToast("No more stock available for this book.", true);
      }
    });

    row.querySelector("[data-remove]").addEventListener("click", () => {
      cart = cart.filter((c) => c.id !== item.id);
      saveCart();
      renderCart();
    });

    container.appendChild(row);
  });

  document.getElementById("cart-total").textContent = "₹" + total.toFixed(0);
  document.getElementById("checkout-btn").disabled = hasUnavailable;
}

function openCheckout() {
  if (cart.length === 0) return;
  closeModal("cart-popup");
  const total = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
  document.getElementById("checkout-total").textContent = "₹" + total.toFixed(0);
  document.getElementById("cust-name").value = currentUser ? currentUser.name : "";
  document.getElementById("checkout-error").hidden = true;
  openModal("checkout-popup");
}

async function submitOrder(e) {
  e.preventDefault();
  const errorBox = document.getElementById("checkout-error");
  const confirmBtn = document.getElementById("confirm-order-btn");
  errorBox.hidden = true;
  confirmBtn.disabled = true;
  confirmBtn.textContent = "Processing...";

  const customer_name = document.getElementById("cust-name").value.trim();
  const address = document.getElementById("cust-address").value.trim();
  const payment_method = document.querySelector('input[name="payment"]:checked').value;

  try {
    const res = await fetch(`${API_BASE}/api/checkout`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: cart.map((i) => ({ id: i.id, quantity: i.quantity })),
        customer_name,
        address,
        payment_method
      })
    });
    const data = await res.json();

    if (!res.ok) {
      errorBox.textContent = data.error || "Purchase failed.";
      errorBox.hidden = false;
      await loadBooks(false);
      return;
    }

    cart = [];
    saveCart();
    closeModal("checkout-popup");

    document.getElementById("success-text").textContent =
      `Order #${data.order_id} confirmed via ${payment_method} for ₹${Number(data.total_amount).toFixed(0)}. Book stock has been updated automatically in Supabase!`;
    openModal("success-popup");

    await loadBooks(false);
  } catch (err) {
    errorBox.textContent = "Server error during checkout. Please try again.";
    errorBox.hidden = false;
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Confirm Purchase";
  }
}

function setupButtons() {
  document.getElementById("search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadBooks(false), 250);
  });

  document.getElementById("genre-select").addEventListener("change", () => loadBooks(false));
  document.getElementById("load-more-btn").addEventListener("click", () => loadBooks(true));

  document.getElementById("cart-btn").addEventListener("click", () => {
    if (!currentUser) {
      openLoginPopup("Please log in or create an account to use the shopping cart.");
      return;
    }
    renderCart();
    openModal("cart-popup");
  });

  document.getElementById("clear-cart-btn").addEventListener("click", () => {
    cart = [];
    saveCart();
    renderCart();
  });

  document.getElementById("checkout-btn").addEventListener("click", openCheckout);
  document.getElementById("checkout-form").addEventListener("submit", submitOrder);

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll(".modal").forEach((modal) => {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.hidden = true;
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal").forEach((modal) => {
        modal.hidden = true;
      });
    }
  });
}

function openModal(id) {
  document.getElementById(id).hidden = false;
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
}

function openLoginPopup(message) {
  if (message) document.getElementById("login-popup-text").textContent = message;
  openModal("login-popup");
}

function showError(msg) {
  const banner = document.getElementById("error-banner");
  banner.textContent = msg;
  banner.hidden = false;
}

function hideError() {
  document.getElementById("error-banner").hidden = true;
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = "toast" + (isError ? " error" : "");
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
