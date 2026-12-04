const state = {
  token: localStorage.getItem("lms-token"),
  account: null,
  page: "dashboard",
  books: [],
  members: [],
  toastTimer: null,
};

const app = document.getElementById("app");
const modal = document.getElementById("modal");
const modalForm = document.getElementById("modal-form");
const modalContent = document.getElementById("modal-content");

const navigation = {
  Librarian: [
    ["dashboard", "Dashboard", "▦"], ["books", "Book catalogue", "▤"],
    ["members", "Members", "♙"], ["registrations", "Registrations", "＋"],
    ["requests", "Borrow requests", "↗"], ["loans", "Loans & returns", "↻"],
    ["overdue", "Overdue books", "◷"], ["fines", "Fines & payments", "₹"],
  ],
  Member: [
    ["dashboard", "Dashboard", "▦"], ["catalogue", "Browse books", "▤"],
    ["my-loans", "My loans", "↻"], ["my-fines", "My fines", "₹"],
    ["membership", "Membership", "♙"],
  ],
};

const pageCopy = {
  dashboard: ["Your library at a glance", "A quick overview of what needs attention."],
  books: ["Book catalogue", "Manage the library collection and copy availability."],
  catalogue: ["Browse the catalogue", "Find a book and request an available copy."],
  members: ["Members", "View member records and manage membership status."],
  registrations: ["Registration requests", "Review new membership applications."],
  requests: ["Borrow requests", "Approve or reject requests from active members."],
  loans: ["Loans & returns", "Review loan activity and process returned books."],
  overdue: ["Overdue books", "Follow up on books that have passed their due date."],
  fines: ["Fines & payments", "Review outstanding fines and record payments."],
  "my-loans": ["My loans", "Track your requests, current loans, and borrowing history."],
  "my-fines": ["My fines", "Review your fines and payment status."],
  membership: ["Membership", "Review your membership details and status."],
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function money(value) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value) || 0);
}

function statusBadge(value) {
  const key = String(value || "Unknown").toLowerCase().replace(/[^a-z]/g, "");
  return `<span class="status status-${key}">${escapeHtml(value || "Unknown")}</span>`;
}

function notify(message, error = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("show"), 3600);
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (state.token) headers.set("Authorization", `Bearer ${state.token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...options, headers });
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    const message = body && typeof body === "object" ? body.detail || body.message : body;
    if (response.status === 401 && state.token) signOut(false);
    throw new Error(message || `Request failed (${response.status})`);
  }
  return body;
}

function signOut(showMessage = true) {
  state.token = null;
  state.account = null;
  localStorage.removeItem("lms-token");
  renderAuth("login");
  if (showMessage) notify("You have been signed out.");
}

function renderAuth(mode, message = "") {
  const isRegister = mode === "register";
  app.innerHTML = `
    <main class="auth-page">
      <section class="auth-intro">
        <div>
          <div class="brand"><span class="brand-mark">L</span><span>Library Management System</span></div>
          <p class="eyebrow">A better way to manage your library</p>
          <h1>Discover your next great read.</h1>
          <p>Browse the collection, keep track of your loans, and let the library take care of the rest.</p>
        </div>
        <div class="auth-art" aria-hidden="true"></div>
      </section>
      <section class="auth-panel">
        <div class="auth-card">
          <h2>${isRegister ? "Create your account" : "Welcome back"}</h2>
          <p class="subheading">${isRegister ? "Submit a membership request to get started. A librarian will review it." : "Sign in to continue to your library workspace."}</p>
          ${message ? `<div class="notice">${escapeHtml(message)}</div><br>` : ""}
          <form id="auth-form" data-mode="${mode}">
            ${isRegister ? `
              <div class="form-grid">
                <div class="field"><label for="fname">First name</label><input id="fname" name="fname" autocomplete="given-name" required></div>
                <div class="field"><label for="lname">Last name</label><input id="lname" name="lname" autocomplete="family-name" required></div>
                <div class="field"><label for="phone">Phone</label><input id="phone" name="phone" type="tel" autocomplete="tel" required></div>
                <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required></div>
                <div class="field full"><label for="address">Address</label><textarea id="address" name="address" autocomplete="street-address" required></textarea></div>
                <div class="field"><label for="username">Username</label><input id="username" name="username" minlength="3" autocomplete="username" required></div>
                <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" minlength="6" autocomplete="new-password" required></div>
              </div>
              <button class="button button-primary" type="submit">Submit membership request</button>
            ` : `
              <div class="field"><label for="username">Username</label><input id="username" name="username" autocomplete="username" required autofocus></div>
              <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
              <button class="button button-primary" type="submit" style="width:100%">Sign in</button>
            `}
          </form>
          <div class="auth-switch">
            ${isRegister ? `Already have an account? <button type="button" data-auth-mode="login">Sign in</button>` : `New to the library? <button type="button" data-auth-mode="register">Request membership</button>`}
          </div>
        </div>
      </section>
    </main>`;
}

function renderShell() {
  const role = state.account.Role;
  const nav = navigation[role] || [];
  const displayName = state.account.Username || "Library user";
  const initials = displayName.slice(0, 1).toUpperCase();
  const copy = pageCopy[state.page] || pageCopy.dashboard;
  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <button class="mobile-menu" type="button" data-toggle-nav aria-label="Toggle navigation">☰</button>
        <div class="brand"><span class="brand-mark">L</span><span>Library Management System</span></div>
        <div class="topbar-right">
          <div class="user-chip"><span class="avatar">${escapeHtml(initials)}</span><div><div class="user-name">${escapeHtml(displayName)}</div><div class="user-role">${role === "Librarian" ? "Librarian" : "Library member"}</div></div></div>
          <button class="button button-secondary button-small" type="button" data-sign-out>Sign out</button>
        </div>
      </header>
      <div class="layout">
        <aside class="sidebar" id="sidebar">
          <p class="nav-label">Workspace</p>
          <nav class="nav-list" aria-label="Main navigation">
            ${nav.map(([key, label, icon]) => `<button class="nav-link ${state.page === key ? "active" : ""}" type="button" data-page="${key}"><span class="nav-icon">${icon}</span>${label}</button>`).join("")}
          </nav>
          <div class="sidebar-note"><strong>${role === "Librarian" ? "Librarian workspace" : "Member workspace"}</strong>${role === "Librarian" ? "Manage the catalogue, members, and circulation from one place." : "Your loans, requests, and membership information are all here."}</div>
        </aside>
        <main class="main">
          <div class="page-heading"><div><p class="eyebrow">${role === "Librarian" ? "Library administration" : "Member portal"}</p><h1>${copy[0]}</h1><p>${copy[1]}</p></div></div>
          <section id="page-content"><div class="loading">Loading your workspace…</div></section>
        </main>
      </div>
    </div>`;
  loadPage().catch(showPageError);
}

function showPageError(error) {
  const content = document.getElementById("page-content");
  if (content) content.innerHTML = `<div class="table-card"><div class="empty-state"><div class="empty-icon">!</div><strong>Could not load this page</strong>${escapeHtml(error.message)}<br><br><button class="button button-secondary" type="button" data-retry>Try again</button></div></div>`;
}

function table(headers, rows, emptyTitle, emptyText) {
  if (!rows.length) return `<div class="table-card"><div class="empty-state"><div class="empty-icon">⌕</div><strong>${escapeHtml(emptyTitle)}</strong>${escapeHtml(emptyText)}</div></div>`;
  return `<div class="table-card"><div class="table-wrap"><table><thead><tr>${headers.map((header) => `<th>${header}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div></div>`;
}

function statCard(label, value, icon, caption = "") {
  return `<article class="stat-card"><div class="stat-top"><span>${escapeHtml(label)}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${escapeHtml(value)}</div><div class="stat-caption">${escapeHtml(caption)}</div></article>`;
}

function pageHeaderAction(label, action) {
  return `<button type="button" class="button button-primary" data-action="${action}">＋ ${escapeHtml(label)}</button>`;
}

async function loadPage() {
  const content = document.getElementById("page-content");
  if (!content) return;
  content.innerHTML = `<div class="loading">Loading…</div>`;
  const role = state.account.Role;
  if (state.page === "dashboard") return role === "Librarian" ? renderLibrarianDashboard(content) : renderMemberDashboard(content);
  if (state.page === "books" && role === "Librarian") return renderBooks(content, false);
  if (state.page === "catalogue" && role === "Member") return renderBooks(content, true);
  if (state.page === "members" && role === "Librarian") return renderMembers(content);
  if (state.page === "registrations" && role === "Librarian") return renderRegistrations(content);
  if (state.page === "requests" && role === "Librarian") return renderRequests(content);
  if (state.page === "loans" && role === "Librarian") return renderLoans(content, false);
  if (state.page === "overdue" && role === "Librarian") return renderOverdue(content);
  if (state.page === "fines" && role === "Librarian") return renderFines(content, false);
  if (state.page === "my-loans" && role === "Member") return renderLoans(content, true);
  if (state.page === "my-fines" && role === "Member") return renderFines(content, true);
  if (state.page === "membership" && role === "Member") return renderMembership(content);
  state.page = "dashboard";
  renderShell();
}

async function loadBookAndMemberMaps() {
  const [books, members] = await Promise.all([api("/books"), api("/members")]);
  state.books = books;
  state.members = members;
  return {
    books: Object.fromEntries(books.map((book) => [book.BID, book])),
    members: Object.fromEntries(members.map((member) => [member.MID, member])),
  };
}

async function getAllLoans(members) {
  return (await Promise.all(members.map((member) => api(`/borrow/member/${encodeURIComponent(member.MID)}`)))).flat();
}

async function renderLibrarianDashboard(content) {
  const [books, members, registrations, requests, overdue, fines] = await Promise.all([
    api("/books"), api("/members"), api("/auth/registrations"), api("/borrow/requests"), api("/borrow/overdue"), api("/fines"),
  ]);
  state.books = books;
  state.members = members;
  const unpaid = fines.filter((fine) => fine.PaymentStatus !== "Paid").reduce((sum, fine) => sum + Math.max(0, Number(fine.FineDue) - Number(fine.AmountPaid)), 0);
  const urgent = [
    ...registrations.filter((item) => item.Status === "Pending").map((item) => ({ title: `${item.FName} ${item.LName}`, meta: "Membership request", action: "registrations" })),
    ...requests.map((item) => ({ title: `Book request · ${item.TID}`, meta: `Member ${item.MID} · Book ${item.BID}`, action: "requests" })),
    ...overdue.slice(0, 3).map((item) => ({ title: `Overdue · ${item.TID}`, meta: `${item.DaysLate} days late`, action: "overdue" })),
  ].slice(0, 6);
  content.innerHTML = `
    <div class="grid stats-grid">
      ${statCard("Active titles", books.length, "▤", "Available in the catalogue")}
      ${statCard("Members", members.filter((member) => member.Status === "Active").length, "♙", "Active memberships")}
      ${statCard("Pending requests", registrations.filter((item) => item.Status === "Pending").length + requests.length, "↗", "Registrations and borrow requests")}
      ${statCard("Outstanding fines", money(unpaid), "₹", `${fines.filter((fine) => fine.PaymentStatus !== "Paid").length} unpaid or partial`)}
    </div>
    <div class="grid dashboard-grid">
      <section class="panel">
        <div class="panel-heading"><h2>Needs your attention</h2><button class="text-button" type="button" data-page="registrations">View registrations</button></div>
        ${urgent.length ? `<div class="quick-list">${urgent.map((item) => `<div class="quick-row"><div><div class="quick-title">${escapeHtml(item.title)}</div><div class="quick-meta">${escapeHtml(item.meta)}</div></div><button class="button button-secondary button-small" type="button" data-page="${item.action}">Review</button></div>`).join("")}</div>` : `<div class="empty-state"><strong>All caught up</strong>There are no pending items right now.</div>`}
      </section>
      <section class="panel">
        <div class="panel-heading"><h2>Quick actions</h2></div>
        <div class="quick-list">
          <div class="quick-row"><div><div class="quick-title">Add a new book</div><div class="quick-meta">Expand the catalogue</div></div><button class="button button-secondary button-small" type="button" data-action="add-book">Add</button></div>
          <div class="quick-row"><div><div class="quick-title">Add a member</div><div class="quick-meta">Create an active membership</div></div><button class="button button-secondary button-small" type="button" data-action="add-member">Add</button></div>
          <div class="quick-row"><div><div class="quick-title">Process returns</div><div class="quick-meta">${overdue.length} overdue loan${overdue.length === 1 ? "" : "s"} to follow up</div></div><button class="button button-secondary button-small" type="button" data-page="loans">Open loans</button></div>
        </div>
      </section>
    </div>`;
}

async function renderMemberDashboard(content) {
  const mid = state.account.MID;
  const [member, loans, fines, books] = await Promise.all([
    api(`/members/${encodeURIComponent(mid)}`),
    api(`/borrow/member/${encodeURIComponent(mid)}`),
    api(`/fines/member/${encodeURIComponent(mid)}`),
    api("/books"),
  ]);
  state.books = books;
  const bookMap = Object.fromEntries(books.map((book) => [book.BID, book]));
  const active = loans.filter((loan) => loan.Status === "Approved");
  const pending = loans.filter((loan) => loan.Status === "Pending");
  const due = fines.filter((fine) => fine.PaymentStatus !== "Paid").reduce((sum, fine) => sum + Math.max(0, Number(fine.FineDue) - Number(fine.AmountPaid)), 0);
  const recent = [...loans].reverse().slice(0, 5);
  content.innerHTML = `
    <div class="grid stats-grid">
      ${statCard("Current loans", active.length, "↻", "Books currently checked out")}
      ${statCard("Pending requests", pending.length, "↗", "Awaiting librarian review")}
      ${statCard("Outstanding fines", money(due), "₹", "Remaining balance")}
      ${statCard("Membership", member.Status || "Unknown", "♙", `Expires ${formatDate(member.ExpiryDate)}`)}
    </div>
    <div class="grid dashboard-grid">
      <section class="panel">
        <div class="panel-heading"><h2>Recent activity</h2><button class="text-button" type="button" data-page="my-loans">View all loans</button></div>
        ${recent.length ? `<div class="quick-list">${recent.map((loan) => `<div class="quick-row"><div><div class="quick-title">${escapeHtml(bookMap[loan.BID]?.Name || ("Book " + loan.BID))}</div><div class="quick-meta">Due ${formatDate(loan.DueDate)} · ${escapeHtml(loan.TID)}</div></div>${statusBadge(loan.Status)}</div>`).join("")}</div>` : `<div class="empty-state"><strong>No borrowing activity yet</strong>Explore the catalogue to find your next read.</div>`}
      </section>
      <section class="panel">
        <div class="panel-heading"><h2>Find a book</h2></div>
        <p class="quick-meta">Browse titles, check availability, and request a copy from the collection.</p>
        <br><button class="button button-primary" type="button" data-page="catalogue">Browse catalogue</button>
      </section>
    </div>`;
}

async function renderBooks(content, memberView, query = "") {
  const books = await api(query ? `/books/search?query=${encodeURIComponent(query)}` : "/books");
  state.books = books;
  const rows = books.map((book) => `<tr>
    <td><strong>${escapeHtml(book.Name)}</strong><div class="table-sub">${escapeHtml(book.BID)}</div></td>
    <td>${escapeHtml(book.Author)}</td><td>${escapeHtml(book.Publisher)}</td>
    <td>${Number(book.AvailableCopies)} / ${Number(book.TotalCopies)}</td>
    <td>${Number(book.AvailableCopies) > 0 ? `<span class="status status-active">Available</span>` : `<span class="status status-inactive">Unavailable</span>`}</td>
    <td><div class="actions">${memberView
      ? Number(book.AvailableCopies) > 0 ? `<button class="button button-primary button-small" type="button" data-action="borrow" data-id="${escapeHtml(book.BID)}">Request</button>` : "—"
      : `<button class="button button-secondary button-small" type="button" data-action="edit-book" data-id="${escapeHtml(book.BID)}">Edit</button><button class="button button-danger button-small" type="button" data-action="deactivate-book" data-id="${escapeHtml(book.BID)}">Deactivate</button>`}
    </div></td></tr>`);
  content.innerHTML = `<div class="toolbar">
    <form class="search-form" id="book-search"><input class="search-input" name="query" type="search" placeholder="Search title or author…" value="${escapeHtml(query)}" aria-label="Search books"><button class="button button-secondary" type="submit">Search</button></form>
    ${memberView ? "" : pageHeaderAction("Add book", "add-book")}
    </div>${table(["Title", "Author", "Publisher", "Available / total", "Availability", "Actions"], rows, query ? "No books found" : "No books in the catalogue", query ? "Try another title or author." : "The library collection is empty.")}`;
}

async function renderMembers(content) {
  const members = await api("/members");
  state.members = members;
  const rows = members.map((member) => `<tr>
    <td><strong>${escapeHtml(member.FName)} ${escapeHtml(member.LName)}</strong><div class="table-sub">${escapeHtml(member.MID)}</div></td>
    <td>${escapeHtml(member.Email)}<div class="table-sub">${escapeHtml(member.Phone)}</div></td>
    <td>${formatDate(member.JoinDate)}</td><td>${formatDate(member.ExpiryDate)}</td><td>${statusBadge(member.Status)}</td>
    <td><div class="actions"><button class="button button-secondary button-small" type="button" data-action="edit-member" data-id="${escapeHtml(member.MID)}">Edit</button><button class="button ${member.Status === "Active" ? "button-danger" : "button-primary"} button-small" type="button" data-action="toggle-member" data-id="${escapeHtml(member.MID)}" data-status="${member.Status === "Active" ? "Inactive" : "Active"}">${member.Status === "Active" ? "Deactivate" : "Activate"}</button></div></td>
  </tr>`);
  content.innerHTML = `<div class="toolbar"><div class="quick-meta">${members.length} member record${members.length === 1 ? "" : "s"}</div>${pageHeaderAction("Add member", "add-member")}</div>${table(["Member", "Contact", "Joined", "Expires", "Status", "Actions"], rows, "No members yet", "New members will appear here.")}`;
}

async function renderRegistrations(content) {
  const registrations = await api("/auth/registrations");
  const pending = registrations.filter((item) => item.Status === "Pending");
  const rows = pending.map((item) => `<tr>
    <td><strong>${escapeHtml(item.FName)} ${escapeHtml(item.LName)}</strong><div class="table-sub">${escapeHtml(item.RID)}</div></td>
    <td>${escapeHtml(item.Email)}<div class="table-sub">${escapeHtml(item.Phone)}</div></td>
    <td>${escapeHtml(item.Username || "—")}</td><td>${formatDate(item.RequestDate)}</td><td>${statusBadge(item.Status)}</td>
    <td><div class="actions"><button class="button button-primary button-small" type="button" data-action="approve-registration" data-id="${escapeHtml(item.RID)}">Approve</button><button class="button button-danger button-small" type="button" data-action="reject-registration" data-id="${escapeHtml(item.RID)}">Reject</button></div></td>
  </tr>`);
  content.innerHTML = `<div class="toolbar"><div class="quick-meta">${pending.length} pending application${pending.length === 1 ? "" : "s"}</div></div>${table(["Applicant", "Contact", "Username", "Requested", "Status", "Actions"], rows, "No pending registrations", "New membership requests will show up here.")}`;
}

async function renderRequests(content) {
  const [requests, maps] = await Promise.all([api("/borrow/requests"), loadBookAndMemberMaps()]);
  const rows = requests.map((item) => `<tr>
    <td><strong>${escapeHtml(item.TID)}</strong><div class="table-sub">Requested ${formatDate(item.RequestDate)}</div></td>
    <td>${escapeHtml(((maps.members[item.MID]?.FName || "") + " " + (maps.members[item.MID]?.LName || "")).trim() || item.MID)}<div class="table-sub">${escapeHtml(item.MID)}</div></td>
    <td>${escapeHtml(maps.books[item.BID]?.Name || item.BID)}<div class="table-sub">${escapeHtml(maps.books[item.BID]?.Author || "")}</div></td>
    <td>${statusBadge(item.Status)}</td>
    <td><div class="actions"><button class="button button-primary button-small" type="button" data-action="approve-borrow" data-id="${escapeHtml(item.TID)}">Approve</button><button class="button button-danger button-small" type="button" data-action="reject-borrow" data-id="${escapeHtml(item.TID)}">Reject</button></div></td>
  </tr>`);
  content.innerHTML = table(["Request", "Member", "Book", "Status", "Actions"], rows, "No pending borrow requests", "Member requests will appear here for review.");
}

async function renderLoans(content, memberView) {
  let loans;
  let maps;
  if (memberView) {
    const mid = state.account.MID;
    [loans, maps] = await Promise.all([
      api(`/borrow/member/${encodeURIComponent(mid)}`),
      (async () => {
        const books = await api("/books");
        state.books = books;
        return { books: Object.fromEntries(books.map((book) => [book.BID, book])), members: {} };
      })(),
    ]);
  } else {
    maps = await loadBookAndMemberMaps();
    loans = await getAllLoans(state.members);
    loans.sort((a, b) => String(b.RequestDate || b.BDate || "").localeCompare(String(a.RequestDate || a.BDate || "")));
  }
  const rows = loans.map((loan) => {
    const member = maps.members[loan.MID];
    const memberName = ((member?.FName || "") + " " + (member?.LName || "")).trim() || loan.MID;
    const loanAction = loan.Status === "Approved"
      ? `<button class="button button-primary button-small" type="button" data-action="return-book" data-id="${escapeHtml(loan.TID)}">Process return</button>`
      : "—";
    return `<tr>
      <td><strong>${escapeHtml(maps.books[loan.BID]?.Name || loan.BID)}</strong><div class="table-sub">${escapeHtml(loan.TID)}</div></td>
      ${memberView ? "" : `<td>${escapeHtml(memberName)}<div class="table-sub">${escapeHtml(loan.MID)}</div></td>`}
      <td>${formatDate(loan.BDate)}</td><td>${formatDate(loan.DueDate)}</td><td>${formatDate(loan.RDate)}</td><td>${statusBadge(loan.Status)}</td>
      ${memberView ? "" : "<td>" + loanAction + "</td>"}
    </tr>`;
  });
  content.innerHTML = table(memberView ? ["Book", "Issued", "Due date", "Returned", "Status"] : ["Book / transaction", "Member", "Issued", "Due date", "Returned", "Status", "Action"], rows, memberView ? "No loans yet" : "No borrowing history", memberView ? "When you request a book, its status will appear here." : "Borrowing transactions will appear here.");
}

async function renderOverdue(content) {
  const [overdue, maps] = await Promise.all([api("/borrow/overdue"), loadBookAndMemberMaps()]);
  const rows = overdue.map((loan) => {
    const member = maps.members[loan.MID];
    return `<tr><td><strong>${escapeHtml(maps.books[loan.BID]?.Name || loan.BID)}</strong><div class="table-sub">${escapeHtml(loan.TID)}</div></td>
      <td>${escapeHtml(((member?.FName || "") + " " + (member?.LName || "")).trim() || loan.MID)}<div class="table-sub">${escapeHtml(loan.MID)}</div></td>
      <td>${formatDate(loan.DueDate)}</td><td>${Number(loan.DaysLate)} days</td>
      <td><button class="button button-primary button-small" type="button" data-action="return-book" data-id="${escapeHtml(loan.TID)}">Process return</button></td></tr>`;
  });
  content.innerHTML = table(["Book / transaction", "Member", "Due date", "Overdue", "Action"], rows, "No overdue books", "There are no currently overdue loans.");
}

async function renderFines(content, memberView) {
  let fines;
  let maps = { books: {}, members: {} };
  if (memberView) {
    fines = await api(`/fines/member/${encodeURIComponent(state.account.MID)}`);
  } else {
    [fines, maps] = await Promise.all([api("/fines"), loadBookAndMemberMaps()]);
  }
  const loans = memberView ? await api(`/borrow/member/${encodeURIComponent(state.account.MID)}`) : await getAllLoans(state.members);
  const loanMap = Object.fromEntries(loans.map((loan) => [loan.TID, loan]));
  const rows = fines.map((fine) => {
    const loan = loanMap[fine.TID];
    const remaining = Math.max(0, Number(fine.FineDue) - Number(fine.AmountPaid));
    const member = loan && maps.members[loan.MID];
    const paymentAction = remaining > 0
      ? `<button class="button button-primary button-small" type="button" data-action="pay-fine" data-id="${escapeHtml(fine.LID)}" data-remaining="${remaining}">Record payment</button>`
      : "-";
    return `<tr><td><strong>${escapeHtml(fine.LID || fine.TID)}</strong><div class="table-sub">Transaction ${escapeHtml(fine.TID)}</div></td>
      ${memberView ? "" : `<td>${escapeHtml(((member?.FName || "") + " " + (member?.LName || "")).trim() || loan?.MID || "—")}</td>`}
      <td>${Number(fine.DaysLate)} days</td><td>${money(fine.FineDue)}</td><td>${money(fine.AmountPaid)}</td><td><strong>${money(remaining)}</strong></td><td>${statusBadge(fine.PaymentStatus)}</td>
      ${memberView ? "" : "<td>" + paymentAction + "</td>"}
    </tr>`;
  });
  content.innerHTML = table(memberView ? ["Fine", "Days late", "Fine due", "Paid", "Remaining", "Status"] : ["Fine", "Member", "Days late", "Fine due", "Paid", "Remaining", "Status", "Action"], rows, "No fines", memberView ? "You have no recorded fines." : "Fine records will appear here when a late return is processed.");
}

async function renderMembership(content) {
  const member = await api(`/members/${encodeURIComponent(state.account.MID)}`);
  content.innerHTML = `<div class="panel" style="max-width:700px">
    <div class="panel-heading"><h2>Membership details</h2>${statusBadge(member.Status)}</div>
    <div class="grid form-grid">
      <div><p class="quick-meta">Member</p><p><strong>${escapeHtml(member.FName)} ${escapeHtml(member.LName)}</strong></p></div>
      <div><p class="quick-meta">Member ID</p><p><strong>${escapeHtml(member.MID)}</strong></p></div>
      <div><p class="quick-meta">Email</p><p><strong>${escapeHtml(member.Email)}</strong></p></div>
      <div><p class="quick-meta">Phone</p><p><strong>${escapeHtml(member.Phone)}</strong></p></div>
      <div><p class="quick-meta">Member since</p><p><strong>${formatDate(member.JoinDate)}</strong></p></div>
      <div><p class="quick-meta">Expires</p><p><strong>${formatDate(member.ExpiryDate)}</strong></p></div>
      <div class="full"><p class="quick-meta">Address</p><p><strong>${escapeHtml(member.Address)}</strong></p></div>
    </div>
    ${member.Status === "Active" ? `<div class="notice">Membership cancellation is permanent. Any active loans must be returned before your membership can be cancelled.</div><br><button class="button button-danger" type="button" data-action="cancel-membership">Cancel membership</button>` : ""}
  </div>`;
}

function openModal(title, content, submitLabel, onSubmit) {
  document.getElementById("modal-title").textContent = title;
  modalContent.innerHTML = content;
  modalForm.querySelector('[type="submit"]').textContent = submitLabel;
  modalForm.onsubmit = async (event) => {
    event.preventDefault();
    const submit = modalForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await onSubmit(new FormData(modalForm));
      modal.close();
    } catch (error) {
      notify(error.message, true);
    } finally {
      submit.disabled = false;
    }
  };
  modal.showModal();
  modalContent.querySelector("input, textarea, select")?.focus();
}

function bookForm(book = {}) {
  return `<div class="form-grid">
    <div class="field full"><label for="book-name">Title</label><input id="book-name" name="name" value="${escapeHtml(book.Name)}" required></div>
    <div class="field"><label for="book-author">Author</label><input id="book-author" name="author" value="${escapeHtml(book.Author)}" required></div>
    <div class="field"><label for="book-publisher">Publisher</label><input id="book-publisher" name="publisher" value="${escapeHtml(book.Publisher)}" required></div>
    <div class="field full"><label for="book-copies">Total copies</label><input id="book-copies" name="total_copies" type="number" min="1" value="${escapeHtml(book.TotalCopies ?? 1)}" required></div>
  </div>`;
}

function memberForm(member = {}, creating = false) {
  return `<div class="form-grid">
    <div class="field"><label for="member-fname">First name</label><input id="member-fname" name="fname" value="${escapeHtml(member.FName)}" required></div>
    <div class="field"><label for="member-lname">Last name</label><input id="member-lname" name="lname" value="${escapeHtml(member.LName)}" required></div>
    <div class="field"><label for="member-phone">Phone</label><input id="member-phone" name="phone" type="tel" value="${escapeHtml(member.Phone)}" required></div>
    <div class="field"><label for="member-email">Email</label><input id="member-email" name="email" type="email" value="${escapeHtml(member.Email)}" required></div>
    <div class="field full"><label for="member-address">Address</label><textarea id="member-address" name="address" required>${escapeHtml(member.Address)}</textarea></div>
    ${creating ? `<div class="field"><label for="member-username">Username</label><input id="member-username" name="username" minlength="3" required></div><div class="field"><label for="member-password">Temporary password</label><input id="member-password" name="password" type="password" minlength="6" required></div>` : ""}
  </div>`;
}

async function handleAction(button) {
  const { action, id } = button.dataset;
  if (action === "add-book") {
    return openModal("Add a book", bookForm(), "Add book", async (form) => {
      await api("/books", { method: "POST", body: JSON.stringify({ name: form.get("name"), author: form.get("author"), publisher: form.get("publisher"), total_copies: Number(form.get("total_copies")) }) });
      notify("Book added to the catalogue.");
      await loadPage();
    });
  }
  if (action === "edit-book") {
    const book = state.books.find((item) => item.BID === id) || await api(`/books/${encodeURIComponent(id)}`);
    return openModal("Edit book", bookForm(book), "Save book", async (form) => {
      await api(`/books/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ name: form.get("name"), author: form.get("author"), publisher: form.get("publisher"), total_copies: Number(form.get("total_copies")) }) });
      notify("Book details updated.");
      await loadPage();
    });
  }
  if (action === "deactivate-book") {
    if (!window.confirm("Deactivate this book? It will no longer appear in the active catalogue.")) return;
    await api(`/books/${encodeURIComponent(id)}`, { method: "DELETE" });
    notify("Book deactivated.");
    return loadPage();
  }
  if (action === "add-member") {
    return openModal("Add a member", memberForm({}, true), "Create member", async (form) => {
      await api("/members", { method: "POST", body: JSON.stringify(Object.fromEntries(form.entries())) });
      notify("Member account created.");
      await loadPage();
    });
  }
  if (action === "edit-member") {
    const member = state.members.find((item) => item.MID === id) || await api(`/members/${encodeURIComponent(id)}`);
    return openModal("Edit member", memberForm(member), "Save member", async (form) => {
      await api(`/members/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(Object.fromEntries(form.entries())) });
      notify("Member details updated.");
      await loadPage();
    });
  }
  if (action === "toggle-member") {
    await api(`/members/${encodeURIComponent(id)}/status`, { method: "PATCH", body: JSON.stringify({ status: button.dataset.status }) });
    notify(`Membership ${button.dataset.status.toLowerCase()}.`);
    return loadPage();
  }
  if (action === "approve-registration" || action === "reject-registration") {
    const decision = action === "approve-registration" ? "approve" : "reject";
    await api(`/auth/registrations/${encodeURIComponent(id)}/${decision}`, { method: "PATCH" });
    notify(`Registration ${decision === "approve" ? "approved" : "rejected"}.`);
    return loadPage();
  }
  if (action === "approve-borrow" || action === "reject-borrow") {
    const decision = action === "approve-borrow" ? "approve" : "reject";
    await api(`/borrow/${encodeURIComponent(id)}/${decision}`, { method: "PATCH" });
    notify(`Borrow request ${decision === "approve" ? "approved" : "rejected"}.`);
    return loadPage();
  }
  if (action === "borrow") {
    await api("/borrow/request", { method: "POST", body: JSON.stringify({ bid: id }) });
    notify("Borrow request submitted for librarian approval.");
    return loadPage();
  }
  if (action === "return-book") {
    return openModal("Process book return", `<div class="notice">Confirm that this book has been returned. The fine, if any, will be calculated using the selected date.</div><div class="field" style="margin-top:16px"><label for="return-date">Return date</label><input id="return-date" name="return_date" type="date" value="${new Date().toISOString().slice(0, 10)}" required></div>`, "Confirm return", async (form) => {
      const result = await api(`/borrow/${encodeURIComponent(id)}/return`, { method: "POST", body: JSON.stringify({ return_date: form.get("return_date") }) });
      notify(result.DaysLate > 0 ? `Return processed. Fine created for ${result.DaysLate} overdue day${result.DaysLate === 1 ? "" : "s"}.` : "Return processed with no fine.");
      await loadPage();
    });
  }
  if (action === "pay-fine") {
    const remaining = Number(button.dataset.remaining);
    return openModal("Record fine payment", `<p class="quick-meta">Remaining balance: <strong>${money(remaining)}</strong></p><div class="field"><label for="payment-amount">Payment amount (₹)</label><input id="payment-amount" name="amount" type="number" min="0.01" max="${remaining}" step="0.01" required></div>`, "Record payment", async (form) => {
      await api(`/fines/${encodeURIComponent(id)}/pay`, { method: "PATCH", body: JSON.stringify({ amount: Number(form.get("amount")) }) });
      notify("Payment recorded.");
      await loadPage();
    });
  }
  if (action === "cancel-membership") {
    if (!window.confirm("Cancel your membership? You must return all active loans first.")) return;
    await api(`/members/${encodeURIComponent(state.account.MID)}/cancel`, { method: "POST" });
    signOut(false);
    notify("Membership cancelled. You have been signed out.");
  }
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  try {
    if (button.dataset.authMode) return renderAuth(button.dataset.authMode);
    if (button.hasAttribute("data-sign-out")) return signOut();
    if (button.hasAttribute("data-toggle-nav")) return document.getElementById("sidebar")?.classList.toggle("open");
    if (button.hasAttribute("data-close-modal")) return modal.close();
    if (button.hasAttribute("data-retry")) return loadPage().catch(showPageError);
    if (button.dataset.page) {
      state.page = button.dataset.page;
      renderShell();
      return;
    }
    if (button.dataset.action) await handleAction(button);
  } catch (error) {
    notify(error.message, true);
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === "auth-form") {
    const data = Object.fromEntries(new FormData(form).entries());
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      if (form.dataset.mode === "register") {
        const result = await api("/auth/register", { method: "POST", body: JSON.stringify(data) });
        renderAuth("login", `Request ${result.RID} submitted. Your membership is pending librarian approval.`);
      } else {
        const result = await api("/auth/login", { method: "POST", body: JSON.stringify(data) });
        state.token = result.access_token;
        localStorage.setItem("lms-token", state.token);
        state.account = { Username: result.username, Role: result.role, MID: result.mid, UID: result.uid };
        state.page = "dashboard";
        renderShell();
      }
    } catch (error) {
      notify(error.message, true);
    } finally {
      submit.disabled = false;
    }
    return;
  }
  if (form.id === "book-search") {
    try {
      const query = new FormData(form).get("query").trim();
      await renderBooks(document.getElementById("page-content"), state.account.Role === "Member", query);
    } catch (error) {
      showPageError(error);
    }
  }
});

modal.addEventListener("click", (event) => {
  if (event.target === modal) modal.close();
});

async function bootstrap() {
  if (!state.token) return renderAuth("login");
  try {
    state.account = await api("/auth/me");
    state.page = "dashboard";
    renderShell();
  } catch (error) {
    signOut(false);
    renderAuth("login", "Your session expired. Please sign in again.");
  }
}

bootstrap();
