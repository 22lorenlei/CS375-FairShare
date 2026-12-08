let dashboardMessage = document.getElementById("dashboard-message");
let dashboardContent = document.getElementById("dashboard-content");
let retryButton = document.getElementById("retry-dashboard");

function dollars(cents) {
  return "$" + (cents / 100).toFixed(2);
}

function dateText(value) {
  if (!value) {
    return "Not set";
  }
  let parts = value.split("-");
  let date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function tripStatus(trip) {
  let now = new Date();
  let today =
    now.getFullYear() +
    "-" +
    String(now.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(now.getDate()).padStart(2, "0");
  if (trip.end_date && trip.end_date < today) {
    return "Past";
  }
  if (trip.start_date && trip.start_date > today) {
    return "Upcoming";
  }
  if (trip.start_date && trip.end_date) {
    return "In progress";
  }
  return "Dates not set";
}

fetch("/navbar.html")
  .then((response) => {
    if (!response.ok) {
      throw new Error("Could not load navigation");
    }
    return response.text();
  })
  .then((html) => {
    let copy = new DOMParser().parseFromString(html, "text/html");
    let navbar = copy.querySelector("nav");
    document.getElementById("navbar").appendChild(navbar);
    let activeLink = navbar.querySelector('a[href="dashboard.html"]');
    activeLink.classList.add("active");
    activeLink.setAttribute("aria-current", "page");
    document.getElementById("logout").addEventListener("click", function () {
      let button = this;
      button.disabled = true;
      fetch("/logout", { method: "POST" })
        .then((response) => {
          if (!response.ok) {
            throw new Error("Could not log out. Please try again.");
          }
          window.location.replace("/login.html");
        })
        .catch((error) => {
          dashboardMessage.textContent = error.message;
          button.disabled = false;
        });
    });
  })
  .catch((error) => {
    dashboardMessage.textContent = error.message;
  });

// Negative balances mean you owe someone. Positive balances mean they owe you.
function showBalances(balances) {
  let oweList = document.getElementById("owe-list");
  let owedList = document.getElementById("owed-list");
  oweList.replaceChildren();
  owedList.replaceChildren();
  for (let i = 0; i < balances.length; i++) {
    let balance = balances[i];
    if (balance.amount_cents === 0) {
      continue;
    }
    let row = document.createElement("div");
    row.className = "dashboard-balance-row";
    let details = document.createElement("div");
    let name = document.createElement("strong");
    name.textContent = balance.username;
    details.appendChild(name);
    let links = document.createElement("div");
    links.className = "dashboard-receipt-links";
    for (let j = 0; j < balance.trips.length; j++) {
      let trip = balance.trips[j];
      for (let source of trip.sources || ["receipt"]) {
        let link = document.createElement("a");
        let page = source === "expense" ? "trip-details.html" : "receipts.html";
        link.href = "/" + page + "?tripId=" + encodeURIComponent(trip.id);
        link.textContent = trip.name + (source === "expense" ? " expenses" : " receipts");
        links.appendChild(link);
      }
    }
    details.appendChild(links);
    let amount = document.createElement("strong");
    amount.textContent = dollars(Math.abs(balance.amount_cents));
    row.append(details, amount);
    if (balance.amount_cents < 0) {
      oweList.appendChild(row);
    } else {
      owedList.appendChild(row);
    }
  }
  if (!oweList.children.length) {
    let empty = document.createElement("p");
    empty.className = "dashboard-empty";
    empty.textContent = "No amounts owed based on your shared costs.";
    oweList.appendChild(empty);
  }
  if (!owedList.children.length) {
    let empty = document.createElement("p");
    empty.className = "dashboard-empty";
    empty.textContent = "No one owes you based on your shared costs.";
    owedList.appendChild(empty);
  }
}

// Build one card for each trip and count the trips that are not finished.
function showTrips(trips) {
  // Put the trips happening now and coming up before past trips.
  trips = trips.slice();
  let statusOrder = ["In progress", "Upcoming", "Dates not set", "Past"];
  trips.sort(function (a, b) {
    let aStatus = tripStatus(a);
    let bStatus = tripStatus(b);
    let order = statusOrder.indexOf(aStatus) - statusOrder.indexOf(bStatus);
    if (order !== 0) {
      return order;
    }
    if (aStatus === "Past") {
      return (b.end_date || "").localeCompare(a.end_date || "");
    }
    return (a.start_date || "").localeCompare(b.start_date || "");
  });

  let list = document.getElementById("dashboard-trips");
  list.replaceChildren();
  let activeCount = 0;
  for (let i = 0; i < trips.length; i++) {
    let trip = trips[i];
    let status = tripStatus(trip);
    if (status === "Upcoming" || status === "In progress") {
      activeCount++;
    }
    let card = document.createElement("article");
    card.className = "dashboard-trip";
    let heading = document.createElement("div");
    heading.className = "dashboard-trip-heading";
    let title = document.createElement("h3");
    title.textContent = trip.name;
    let badge = document.createElement("span");
    badge.className = "dashboard-status";
    if (status === "In progress") {
      badge.classList.add("current");
    }
    badge.textContent = status;
    heading.append(title, badge);
    let destination = document.createElement("p");
    destination.textContent = trip.destination || "Destination not set";
    let dates = document.createElement("p");
    let memberText = " members";
    if (trip.member_count === 1) {
      memberText = " member";
    }
    dates.textContent =
      dateText(trip.start_date) +
      " – " +
      dateText(trip.end_date) +
      " · " +
      trip.member_count +
      memberText;
    card.append(heading, destination, dates);
    let totals = document.createElement("dl");
    totals.className = "dashboard-trip-money";
    let labels = ["Budget", "Costs", "Remaining"];
    let amounts = [
      trip.budget_cents,
      trip.cost_cents,
      trip.budget_cents - trip.cost_cents,
    ];
    for (let j = 0; j < labels.length; j++) {
      let column = document.createElement("div");
      let label = document.createElement("dt");
      label.textContent = labels[j];
      let amount = document.createElement("dd");
      amount.textContent = dollars(amounts[j]);
      if (j === 2 && amounts[j] < 0) {
        amount.className = "over-budget";
      }
      column.append(label, amount);
      totals.appendChild(column);
    }
    card.appendChild(totals);
    if (trip.budget_cents > 0) {
      let progress = document.createElement("progress");
      progress.max = trip.budget_cents;
      progress.value = Math.min(trip.cost_cents, trip.budget_cents);
      progress.setAttribute("aria-label", trip.name + " budget used");
      card.appendChild(progress);
    }
    let budgetNote = document.createElement("p");
    if (trip.cost_cents > trip.budget_cents) {
      budgetNote.textContent =
        dollars(trip.cost_cents - trip.budget_cents) + " over budget";
      budgetNote.className = "over-budget";
    } else {
      budgetNote.textContent =
        "Costs include recorded expenses and travel plans.";
    }
    card.appendChild(budgetNote);
    let actions = document.createElement("div");
    actions.className = "dashboard-trip-actions";
    let overview = document.createElement("a");
    overview.href = "/trip.html?tripId=" + encodeURIComponent(trip.id);
    overview.textContent = "View trip";
    let expenses = document.createElement("a");
    expenses.href = "/trip-details.html?tripId=" + encodeURIComponent(trip.id);
    expenses.textContent = "Expenses";
    actions.append(overview, expenses);
    card.appendChild(actions);
    list.appendChild(card);
  }
  document.getElementById("active-count").textContent = activeCount;
  if (trips.length === 0) {
    let empty = document.createElement("p");
    empty.className = "dashboard-empty";
    empty.textContent =
      "No trips yet. Open My Trips to create your first trip or ask a friend to add you.";
    list.appendChild(empty);
  }
}

function loadDashboard() {
  dashboardMessage.textContent = "Loading your dashboard…";
  dashboardContent.hidden = true;
  retryButton.hidden = true;
  fetch("/api/dashboard")
    .then((response) => {
      if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Please log in to view your dashboard.");
      }
      if (!response.ok) {
        throw new Error("Could not load dashboard. Please try again.");
      }
      return response.json();
    })
    .then((data) => {
      document.getElementById("welcome").textContent =
        "Welcome back, " + data.username;
      document.getElementById("trip-count").textContent = data.trips.length;
      document.getElementById("you-owe").textContent = dollars(
        data.you_owe_cents,
      );
      document.getElementById("owed-to-you").textContent = dollars(
        data.owed_to_you_cents,
      );
      let unassigned = document.getElementById("unassigned-expenses");
      let count = data.unassigned_expense_count || 0;
      unassigned.hidden = count === 0;
      unassigned.textContent = count + (count === 1 ? " expense is" : " expenses are") +
        " excluded from balances until a price and payer are assigned on the Expenses page.";
      showBalances(data.balances);
      showTrips(data.trips);
      dashboardMessage.textContent = "";
      dashboardContent.hidden = false;
    })
    .catch((error) => {
      dashboardMessage.textContent = error.message;
      retryButton.hidden = false;
    });
}
retryButton.addEventListener("click", loadDashboard);
loadDashboard();
