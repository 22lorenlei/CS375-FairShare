// FairShare itinerary - month and day views for a single trip.
// Uses the same /trips, /loadEvents and /addEvent routes as the My Trips page.
let currentDate = new Date();
let events = [];
let selectedTrip = null;
let tripId = Number(new URLSearchParams(window.location.search).get("tripId"));

console.log(tripId);

let editButton = document.getElementById("editEventButton");
let cancelEditButton = document.getElementById("cancelEditButton");
let detailsModal = document.getElementById("detailsModal");
let deleteEventButton = document.getElementById("deleteEventButton");
let saveChangesButton = document.getElementById("saveChangesButton");
let dayView = document.getElementById("dayView");

function dateText(date) {
    let month = String(date.getMonth() + 1).padStart(2, "0");
    let day = String(date.getDate()).padStart(2, "0");
    return date.getFullYear() + "-" + month + "-" + day;
}

function formatDate(value) {
    if (!value) return "Not set";
    let parts = value.substring(0, 10).split("-");
    let date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function minutesFromTime(time) {
    let parts = time.split(":");
    return Number(parts[0]) * 60 + Number(parts[1]);
}

function timeInputValue(minutes) {
    let hour = String(Math.floor(minutes / 60)).padStart(2, "0");
    let minute = String(minutes % 60).padStart(2, "0");
    return hour + ":" + minute;
}

function timeLabel(minutes) {
    let hour = Math.floor(minutes / 60) % 24;
    let minute = String(minutes % 60).padStart(2, "0");
    let period = "AM";
    if (hour >= 12) period = "PM";
    if (hour > 12) hour -= 12;
    if (hour === 0) hour = 12;
    return hour + ":" + minute + " " + period;
}

function showMessage(text, type) {
    let message = document.getElementById("message");
    message.textContent = text;
    message.className = "itinerary-message" + (type ? " " + type : "");
}

function checkResponse(response, message) {
    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Please log in first");
    }
    if (!response.ok) {
        return response.json().catch(function () { return {}; }).then(function (data) {
            throw new Error(data.error || data.message || message);
        });
    }
    return response.json();
}

function loadNavbar() {
    fetch("/navbar.html")
    .then(function (response) {
        if (!response.ok) throw new Error("Could not load navigation");
        return response.text();
    })
    .then(function (html) {
        let copy = new DOMParser().parseFromString(html, "text/html");
        let navbar = copy.querySelector("nav");
        document.getElementById("navbar").appendChild(navbar);
        document.getElementById("logout").addEventListener("click", function () {
            let button = this;
            button.disabled = true;
            fetch("/logout", { method: "POST" })
            .then(function (response) {
                if (!response.ok) throw new Error("Could not log out");
                window.location.replace("/login.html");
            })
            .catch(function () {
                button.disabled = false;
                showMessage("Could not log out. Please try again.", "error");
            });
        });
    })
    .catch(function (error) { console.log(error); });
}

// Refresh events after adding one; each event may cover several dates.
function loadEvents() {
    return fetch("/loadEvents?tripId=" + encodeURIComponent(tripId))
    .then(function (response) { return checkResponse(response, "Could not load events"); })
    .then(function (data) {
        events = Array.isArray(data.result) ? data.result : [];
        events.sort(function (a, b) {
            let startA = (a.start_date || "") + (a.start_time || "");
            let startB = (b.start_date || "") + (b.start_time || "");
            return startA.localeCompare(startB);
        });
        document.getElementById("eventCount").textContent = events.length;
        document.getElementById("eventCountLabel").textContent = events.length === 1 ? "event planned" : "events planned";
        showCalendar();
    });
}

function loadTrip() {
    fetch("/trips")
    .then(function (response) { return checkResponse(response, "Could not load trips"); })
    .then(function (data) {
        let trips = Array.isArray(data.rows) ? data.rows : [];
        selectedTrip = trips.find(function (item) { return Number(item.id) === tripId; });
        if (!selectedTrip) throw new Error("This trip was not found in your trips.");

        document.getElementById("tripName").textContent = selectedTrip.name + " Itinerary";
        let details = [];
        if (selectedTrip.destination) details.push(selectedTrip.destination);
        if (selectedTrip.start_date && selectedTrip.end_date) {
            details.push(formatDate(selectedTrip.start_date) + " - " + formatDate(selectedTrip.end_date));
        }
        document.getElementById("tripDetails").textContent = details.join("  •  ");

        let tripStart = (selectedTrip.start_date || "").substring(0, 10);
        let tripEnd = (selectedTrip.end_date || "").substring(0, 10);
        let dateInputs = ["eventStartDate", "eventEndDate", "editStartDate", "editEndDate"];
        for (let id of dateInputs) {
            document.getElementById(id).min = tripStart;
            document.getElementById(id).max = tripEnd;
        }

        // Start on the month the trip begins, not necessarily the current month.
        if (selectedTrip.start_date) {
            let parts = selectedTrip.start_date.substring(0, 10).split("-");
            currentDate = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
        }
        showMessage("");
        showCalendar();
        return loadEvents();
    })
    .catch(function (error) {
        showMessage(error.message, "error");
    });
}

function showEventDetails(item) {
    detailsModal.classList.remove("editing");
    document.getElementById("detailsTitle").textContent = item.event_name || "Event";
    document.getElementById("detailCategory").textContent = item.category || "Not set";
    let start = formatDate(item.start_date);
    let end = formatDate(item.end_date || item.start_date);
    document.getElementById("detailDates").textContent = start === end ? start : start + " - " + end;
    let time = "No time set";
    if (item.start_time && item.end_time) {
        time = timeLabel(minutesFromTime(item.start_time)) + " – " + timeLabel(minutesFromTime(item.end_time));
    }
    document.getElementById("detailTime").textContent = time;
    document.getElementById("detailLocation").textContent = item.location || "Not set";
    let price = Number(item.total_price);
    document.getElementById("detailPrice").textContent = item.total_price == null || !Number.isFinite(price)
        ? "Not known yet" : price.toLocaleString("en-US", { style: "currency", currency: "USD" });
    document.getElementById("detailsModal").style.display = "flex";
    document.getElementById("closeDetailsModal").focus();
	detailsModal.dataset.eventId = item.id;
    	document.getElementById("editEventName").value = item.event_name || "Event";
	document.getElementById("editCategory").value = item.category || "Not set";
	document.getElementById("editStartDate").value = item.start_date;
	document.getElementById("editEndDate").value = item.end_date || item.start_date;
	document.getElementById("editStartTime").value = item.start_time || "";
	document.getElementById("editEndTime").value = item.end_time || "";
	document.getElementById("editPrice").value = item.total_price ?? "";
	document.getElementById("editEventLocation").value = item.location || "Not set";
}

function addEvent(date) {
    if (!selectedTrip) return;
    document.getElementById("eventForm").reset();
    document.getElementById("eventFormMessage").textContent = "";
    document.getElementById("eventStartDate").value = date;
    document.getElementById("eventEndDate").value = date;
    document.getElementById("eventEndDate").min = date;
    document.getElementById("eventModal").style.display = "flex";
    document.getElementById("eventName").focus();
}

function isTripDate(date) {
    let input = document.getElementById("eventStartDate");
    return input.min && input.max && date >= input.min && date <= input.max;
}

function eventsOnDay(date) {
    let dayEvents = [];
    for (let item of events) {
        let end = item.end_date || item.start_date;
        if (!item.start_date || date < item.start_date || date > end) continue;
        // Midnight belongs to the next day, when this event is already over.
        if (date === end && item.start_time && item.end_time === "00:00") continue;
        dayEvents.push(item);
    }
    return dayEvents;
}

function eventButton(item) {
    let button = document.createElement("button");
    button.type = "button";
    button.className = "event";
    button.textContent = item.event_name || "Untitled event";
    button.title = button.textContent;
    button.addEventListener("click", function () { showEventDetails(item); });
    return button;
}

function makeDayCell(day, today) {
    let date = dateText(day);
    let cell = document.createElement("td");
    if (date === today) cell.className = "today-date";

    let top = document.createElement("div");
    top.className = "day-top";
    let number = document.createElement("button");
    number.type = "button";
    number.id = "day-" + date;
    number.className = "day-number";
    number.textContent = day.getDate();
    number.disabled = !selectedTrip;
    number.setAttribute("aria-label", "View schedule for " + formatDate(date));
    top.appendChild(number);
    cell.appendChild(top);

    cell.addEventListener("click", function (event) {
        if (!selectedTrip) return;
        if (event.target === cell || event.target === top || event.target === number) {
            currentDate = day;
            setDayView(true);
            document.getElementById("backToMonth").focus();
        }
    });

    if (isTripDate(date)) {
        let plus = document.createElement("button");
        plus.type = "button";
        plus.className = "addButton";
        plus.textContent = "+";
        plus.setAttribute("aria-label", "Add event for " + formatDate(date));
        plus.addEventListener("click", function () { addEvent(date); });
        top.appendChild(plus);
    }

    let dayEvents = eventsOnDay(date);
    for (let i = 0; i < dayEvents.length; i++) {
        let button = eventButton(dayEvents[i]);
        if (i >= 3) button.hidden = true;
        cell.appendChild(button);
    }
    if (dayEvents.length > 3) {
        let more = document.createElement("button");
        more.type = "button";
        more.className = "more-events";
        more.textContent = "+" + (dayEvents.length - 3) + " more";
        more.addEventListener("click", function () {
            for (let button of cell.querySelectorAll(".event[hidden]")) {
                button.hidden = false;
            }
            more.remove();
        });
        cell.appendChild(more);
    }
    return cell;
}

function showCalendar() {
    if (!dayView.hidden) {
        showDay();
        return;
    }
    let year = currentDate.getFullYear();
    let month = currentDate.getMonth();
    let firstDay = new Date(year, month, 1).getDay();
    let daysInMonth = new Date(year, month + 1, 0).getDate();
    let today = dateText(new Date());
    let body = document.getElementById("calendarBody");

    document.getElementById("calendarTitle").textContent = currentDate.toLocaleDateString("en-US", {
        month: "long", year: "numeric"
    });
    body.replaceChildren();

    // Start at the Sunday of the first week, then fill one week at a time.
    let day = 1 - firstDay;
    while (day <= daysInMonth) {
        let row = document.createElement("tr");
        for (let weekday = 0; weekday < 7; weekday++) {
            if (day < 1 || day > daysInMonth) {
                let cell = document.createElement("td");
                cell.className = "outside-month";
                row.appendChild(cell);
            } else {
                row.appendChild(makeDayCell(new Date(year, month, day), today));
            }
            day++;
        }
        body.appendChild(row);
    }
}

function setDayView(open) {
    dayView.hidden = !open;
    document.getElementById("monthView").hidden = open;
    document.getElementById("backToMonth").hidden = !open;
    document.getElementById("dayAdd").hidden = true;
    let view = "month";
    if (open) view = "day";
    document.getElementById("viewLabel").textContent = view.toUpperCase() + " VIEW";
    document.getElementById("previous").setAttribute("aria-label", "Previous " + view);
    document.getElementById("next").setAttribute("aria-label", "Next " + view);
    showCalendar();
}

function showDay() {
    let date = dateText(currentDate);
    let dayEvents = eventsOnDay(date);
    let timeline = document.getElementById("dayEvents");
    let untimed = document.getElementById("untimedEvents");
    let scrollToStart = dayView.dataset.date !== date || timeline.childElementCount === 0;
    let scrollMinute = 8 * 60;
    document.getElementById("calendarTitle").textContent = currentDate.toLocaleDateString("en-US", {
        weekday: "long", month: "long", day: "numeric", year: "numeric"
    });
    let canAdd = isTripDate(date);
    document.getElementById("dayAdd").hidden = !canAdd;
    timeline.style.cursor = canAdd ? "pointer" : "";
    timeline.title = canAdd ? "Click an empty time to add an event" : "";
    document.getElementById("emptyDay").hidden = dayEvents.length > 0;
    timeline.replaceChildren();
    untimed.replaceChildren();

    for (let item of dayEvents) {
        let button = eventButton(item);
        if (!item.start_time || !item.end_time) {
            untimed.appendChild(button);
            continue;
        }

        // Show only the part of an overnight event that falls on this date.
        let start = 0;
        let end = 24 * 60;
        if (date === item.start_date) start = minutesFromTime(item.start_time);
        if (date === (item.end_date || item.start_date)) end = minutesFromTime(item.end_time);

        // Each minute is one row. Midnight starts at row 1.
        button.style.gridRowStart = start + 1;
        button.style.gridRowEnd = end + 1;
        button.textContent += " · " + timeLabel(start) + " – " + timeLabel(end);
        button.title = button.textContent;
        if (timeline.childElementCount === 0) scrollMinute = Math.max(0, start - 30);
        timeline.appendChild(button);
    }
    document.getElementById("untimedRow").hidden = untimed.childElementCount === 0;

    if (scrollToStart) {
        document.getElementById("dayScroll").scrollTop = timeline.offsetHeight * scrollMinute / 1440;
    }
    dayView.dataset.date = date;
}

for (let hour = 0; hour < 24; hour++) {
    let label = document.createElement("div");
    label.textContent = timeLabel(hour * 60);
    document.getElementById("dayHours").appendChild(label);
}

// Submit the same event fields used by the existing Add Event form.
document.getElementById("eventForm").addEventListener("submit", function (event) {
    event.preventDefault();
    if (!selectedTrip) return;

    let start = document.getElementById("eventStartDate").value;
    let end = document.getElementById("eventEndDate").value;
    let feedback = document.getElementById("eventFormMessage");
    if (end < start) {
        feedback.textContent = "End date must be on or after the start date.";
        return;
    }

    let button = document.getElementById("saveEvent");
    button.disabled = true;
    feedback.textContent = "";
    fetch("/addEvent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            tripId: tripId,
            eventName: document.getElementById("eventName").value.trim(),
            eventCategory: document.getElementById("eventCategory").value.trim(),
            eventTotalPrice: document.getElementById("eventTotalPrice").value === ""
                ? null
                : Number(document.getElementById("eventTotalPrice").value),
            eventStartDate: start,
            eventEndDate: end,
            eventStartTime: document.getElementById("eventStartTime").value,
            eventEndTime: document.getElementById("eventEndTime").value,
            eventLocation: document.getElementById("eventLocation").value.trim()
        })
    })
    .then(function (response) { return checkResponse(response, "Could not add event"); })
    .then(function () {
        document.getElementById("eventModal").style.display = "none";
        showMessage("Event added successfully.", "success");
        return loadEvents().catch(function () {
            showMessage("Event saved, but the calendar could not refresh. Reload the page to see it.", "error");
        });
    })
    .catch(function (error) { feedback.textContent = error.message; })
    .finally(function () { button.disabled = false; });
});

document.getElementById("eventStartDate").addEventListener("change", function () {
    let endDate = document.getElementById("eventEndDate");
    endDate.min = this.value || this.min;
    if (endDate.value < this.value) endDate.value = this.value;
});

function closeModal(id) { document.getElementById(id).style.display = "none"; }
document.getElementById("closeEventModal").addEventListener("click", function () { closeModal("eventModal"); });

document.getElementById("closeDetailsModal").addEventListener("click", function () { 
	closeModal("detailsModal"); 
	detailsModal.classList.remove('editing');
});

window.addEventListener("click", function (event) {
    if (event.target.id === "eventModal" || event.target.id === "detailsModal") closeModal(event.target.id);
});
window.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
        closeModal("eventModal");
        closeModal("detailsModal");
    }
});

function moveCalendar(amount) {
    if (dayView.hidden) {
        currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + amount, 1);
    } else {
        currentDate.setDate(currentDate.getDate() + amount);
    }
    showCalendar();
}
document.getElementById("previous").addEventListener("click", function () { moveCalendar(-1); });
document.getElementById("next").addEventListener("click", function () { moveCalendar(1); });
document.getElementById("backToMonth").addEventListener("click", function () {
    setDayView(false);
    document.getElementById("day-" + dateText(currentDate)).focus();
});
document.getElementById("dayAdd").addEventListener("click", function () {
    addEvent(dateText(currentDate));
});

document.getElementById("dayEvents").addEventListener("click", function (event) {
    if (event.target !== this) return;
    let date = dateText(currentDate);
    if (!isTripDate(date)) return;

    // Measure from the top of the full day, including the hours scrolled out of view.
    let grid = this.getBoundingClientRect();
    let y = event.clientY - grid.top;
    if (y < 0 || y >= grid.height) return;
    let slot = Math.floor(y * 96 / grid.height);
    let start = slot * 15;
    let end = start + 30;
    let endDate = date;

    if (end >= 1440) {
        let tomorrow = new Date(currentDate);
        tomorrow.setDate(tomorrow.getDate() + 1);
        let nextDate = dateText(tomorrow);
        if (isTripDate(nextDate)) {
            endDate = nextDate;
            end -= 1440;
        } else {
            end = 23 * 60 + 59;
        }
    }

    addEvent(date);
    document.getElementById("eventEndDate").value = endDate;
    document.getElementById("eventStartTime").value = timeInputValue(start);
    document.getElementById("eventEndTime").value = timeInputValue(end);
});

document.getElementById("today").addEventListener("click", function () {
    currentDate = new Date();
    showCalendar();
});

editButton.addEventListener("click", function (e) {
	e.preventDefault();
	document.getElementById("editEventMessage").textContent = "";
	detailsModal.classList.add("editing");    
});

cancelEditButton.addEventListener("click", function (e) {
	e.preventDefault();
	detailsModal.classList.remove("editing");
});

deleteEventButton.addEventListener("click", function () {
	let eventId = detailsModal.dataset.eventId;

	fetch("/deleteEvent", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			eventId: eventId,
			tripId: tripId
		}),
	}).then(function (response) {
		return checkResponse(response, "Could not delete event"); 
	}).then(function (data) {
		closeModal("detailsModal"); 
		detailsModal.classList.remove("editing");
		loadEvents();
	}).catch(function (error) {
		console.log(error);
	});
});

saveChangesButton.addEventListener("click", function () {
	let eventId = detailsModal.dataset.eventId;
	let eventName = document.getElementById("editEventName").value;
	let eventCategory = document.getElementById("editCategory").value;
	let startDate = document.getElementById("editStartDate").value;
	let endDate = document.getElementById("editEndDate").value;
	let eventLocation = document.getElementById("editEventLocation").value;
	let price = document.getElementById("editPrice").value;
	let feedback = document.getElementById("editEventMessage");

	feedback.textContent = "";
	if (!document.getElementById("editStartDate").reportValidity() ||
	    !document.getElementById("editEndDate").reportValidity()) {
		return;
	}
	if (endDate < startDate) {
		feedback.textContent = "End date must be on or after the start date.";
		return;
	}

	fetch("/editEvent", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			tripId: tripId,
			eventId: eventId,
			eventName: eventName,
			eventCategory: eventCategory,
			startDate: startDate,
			endDate: endDate,
			startTime: document.getElementById("editStartTime").value,
			endTime: document.getElementById("editEndTime").value,
			eventLocation: eventLocation,
			price: price === "" ? null : price
		}),
	}).then(function (response) {
		return checkResponse(response, "Could not edit event");
	}).then(function (data) {
		closeModal("detailsModal");
		detailsModal.classList.remove("editing");
		loadEvents();
	}).catch(function (error) {
		feedback.textContent = error.message;
	});
});

loadNavbar();
showCalendar();
if (!Number.isInteger(tripId) || tripId < 1) {
    document.getElementById("tripDetails").textContent = "No trip selected";
    showMessage("Open an itinerary from My Trips to select a trip.", "error");
} else {
    loadTripNavigation("itinerary");
    loadTrip();
}
