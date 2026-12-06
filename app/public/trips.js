
let allTrips = [];
let selectedTab = "active";

let openButton = document.getElementById("openModal");
let closeButton = document.getElementById("closeModal");
let tripModal = document.getElementById("tripModal");
let tripForm = document.getElementById("tripForm");
let tripsDiv = document.getElementById("trips");

let activeTab = document.getElementById("activeTab");
let pastTab = document.getElementById("pastTab");

let createMessage = document.getElementById("createMessage");

let membersModal = document.getElementById("membersModal");
let closeMembersButton = document.getElementById("closeMembersModal");
let membersForm = document.getElementById("membersForm");
let membersMessage = document.getElementById("membersMessage");

let addEventModal = document.getElementById("addEventModal");
let closeAddEventModal = document.getElementById("closeAddEventModal");
let addEventModalForm = document.getElementById("addEventForm");

let editEventModal = document.getElementById("editEventModal");
let closeEditEventModal = document.getElementById("closeEditEventModal");
let editEventModalTable = document.getElementById("editEventModalTable");

let editTripModal = document.getElementById("editTripModal");
let editTripModalMessage = document.getElementById("editTripModalMessage");
let closeEditTripModal = document.getElementById("closeEditModal");
let editTripForm = document.getElementById("editTripForm");
let submitEditTrip = document.getElementById("editTrip");
let deleteEditTrip = document.getElementById("deleteTrip");
let autoFriends = document.getElementById("autoFriends");

let selectedTripId = null;

// Load navbar from separate HTML file
fetch("/navbar.html")
.then(function (response) {
    if (!response.ok) {
        throw new Error("Could not load navbar");
    }
    return response.text();
})
.then(function (html) {
    let documentCopy = new DOMParser().parseFromString(html, "text/html");
    let navbar = documentCopy.querySelector("nav");

    document.getElementById("navbar").appendChild(navbar);
    document.getElementById("logout").addEventListener("click", function () {
        let button = this;
        button.disabled = true;
        fetch("/logout", { method: "POST" })
        .then(function (response) {
            if (!response.ok) throw new Error("Could not log out. Please try again.");
            window.location.replace("/login.html");
        })
        .catch(function (error) {
            tripsDiv.textContent = error.message;
            button.disabled = false;
        });
    });
})
.catch(function (error) {
    console.log(error);
});


// Load trips for the signed-in user.
fetch("/auth/me")
.then(function (response) {
    checkSession(response);
    if (!response.ok) throw new Error("Could not load account");
    openButton.disabled = false;
    loadTrips();
})
.catch(function (error) {
    tripsDiv.textContent = error.message;
});

function checkSession(response) {
    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Please log in again");
    }
}

// Open create trip modal
openButton.addEventListener("click", function () {
    tripModal.style.display = "flex";
    createMessage.textContent = "";
});


// Close create trip modal
closeButton.addEventListener("click", function () {
    tripModal.style.display = "none";
});

closeEditTripModal.addEventListener("click", function () {
    editTripModal.style.display = "none";
});

// Close create trip modal
window.addEventListener("click", function (event) {
    if (event.target === tripModal) {
        tripModal.style.display = "none";
    }

    if (event.target === membersModal) {
        membersModal.style.display = "none";
    }
});

// Close Add Members modal with X button
closeMembersButton.addEventListener("click", function () {
    membersModal.style.display = "none";
});

// Create a new trip
tripForm.addEventListener("submit", function (event) {
    event.preventDefault();

    let name = document.getElementById("tripName").value.trim();
    let destination = document.getElementById("destination").value.trim();
    let startDate = document.getElementById("startDate").value;
    let endDate = document.getElementById("endDate").value;
    let budget = Number(document.getElementById("budget").value);
    let membersText = document.getElementById("members").value;

    if (endDate < startDate) {
        createMessage.textContent = "End date must be after start date";
        return;
    }

    let members = membersText.split(",")
        .map(function (username) {
            return username.trim();
        })
        .filter(function (username) {
            return username !== "";
        });

    let createButton = document.getElementById("createTrip");
    createButton.disabled = true;

    fetch("/trips", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            name: name,
            destination: destination,
            startDate: startDate,
            endDate: endDate,
            budget: budget,
            members: members
        })
    })
    .then(function (response) {
        checkSession(response);
        if (!response.ok) {
            return response.json().then(function (data) {
                throw new Error(data.error || "Could not create trip");
            });
        }
        return response.json();
    })
    .then(function () {
        tripForm.reset();
        tripModal.style.display = "none";
        loadTrips();
    })
    .catch(function (error) {
        createMessage.textContent = error.message;
    })
    .finally(function () {
        createButton.disabled = false;
    });
});

// Load trips from database
function loadTrips() {
    fetch("/trips")
    .then(function (response) {
        checkSession(response);
        if (!response.ok) {
            throw new Error("Could not load trips");
        }
        return response.json();
    })
    .then(function (data) {
        allTrips = data.rows;
        displayTrips();
    })
    .catch(function (error) {
        console.log(error);
        tripsDiv.textContent = "Could not load trips";
    });
}

function loadEvents() {
	let route = "/loadEvents?tripId=" + selectedTripId;
	fetch(route)
	.then(function (response) {
		checkSession(response);
		if (!response.ok) {
			throw new Error("Could not load events");
		}
		return response.json();
	}).then(function (data) {
		let contents = data.result;
		console.log(contents);	
		editEventModalTable.textContent = "";
		for (let content of contents) {
			let tr = document.createElement("tr");
			tr.classList.add('event-table');
			for (let [key, value] of Object.entries(content)) {
				let td = document.createElement("td");
				td.textContent = value;
				td.classList.add('event-table');
				tr.append(td);
			}
			let deleteEventButton = document.createElement("button");
			deleteEventButton.textContent = "Delete";
			let eventId = content.id;
			tr.dataset.eventId = eventId;
			deleteEventButton.addEventListener("click", function () {
				deleteEvent(selectedTripId, eventId);
			});
			editEventModalTable.append(tr);
		}
	}).catch(function (error) {
		console.log(error);
	});
}

// Format a date without timezone changes
function formatDate(dateString) {
    if (!dateString) {
        return "Not set";
    }

    let parts = dateString.substring(0, 10).split("-");
    let date = new Date(
        Number(parts[0]),
        Number(parts[1]) - 1,
        Number(parts[2])
    );

    return date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
    });
}


// Display active or past trips
function displayTrips() {
    tripsDiv.replaceChildren();

    let today = new Date();
    let todayString =
        today.getFullYear() + "-" +
        String(today.getMonth() + 1).padStart(2, "0") + "-" +
        String(today.getDate()).padStart(2, "0");

    let visibleTrips = allTrips.filter(function (trip) {
        let isPast = trip.end_date && trip.end_date < todayString;

        if (selectedTab === "past") {
            return isPast;
        }

        return !isPast;
    });

    if (visibleTrips.length === 0) {
        let message = document.createElement("p");
        message.className = "empty-message";
        message.textContent = "No trips to display";
        tripsDiv.appendChild(message);
        return;
    }

    for (let i = 0; i < visibleTrips.length; i++) {
        let trip = visibleTrips[i];

        let card = document.createElement("div");
        card.className = "trip-card";

        let details = document.createElement("div");
        details.className = "trip-details";

        let title = document.createElement("h3");
        title.textContent = trip.name;

        let dates = document.createElement("p");
        dates.textContent = formatDate(trip.start_date) + " - " + formatDate(trip.end_date);

        let members = document.createElement("p");
        members.textContent = trip.member_count + (trip.member_count === 1 ? " member" : " members");

        let buttons = document.createElement("div");
        buttons.className = "trip-buttons";

        let viewButton = document.createElement("button");
        viewButton.className = "view-button";
        viewButton.textContent = "View Trip";
        viewButton.addEventListener("click", function () {
            window.location.href = "/trip.html?tripId=" + encodeURIComponent(trip.id);
        });

        // Keep View Trip going to travel searches, and provide a separate calendar link.
        let itineraryButton = document.createElement("button");
        itineraryButton.className = "view-button";
        itineraryButton.textContent = "Itinerary";
        itineraryButton.addEventListener("click", function () {
            window.location.href = "/itinerary.html?tripId=" + encodeURIComponent(trip.id);
        });

        let addMembersButton = document.createElement("button");
        addMembersButton.className = "view-button";
        addMembersButton.textContent = "Add Members";

        addMembersButton.addEventListener("click", function () {
            selectedTripId = trip.id;
            membersMessage.textContent = "";
            membersForm.reset();
            membersModal.style.display = "flex";
	    autoPopulateFriends();
        });

	let editTripsButton = document.createElement("button");
	editTripsButton.className = "view-button";
	editTripsButton.textContent = "Edit Trip";

	editTripsButton.addEventListener("click", function () {
	    selectedTripId = trip.id;
	    populateEditForm(selectedTripId);
	    editTripModalMessage.textContent = "";
	    editTripForm.reset();
	    editTripModal.style.display = "flex";   
	    editTripForm.dataset.tripId = selectedTripId;
	});

        buttons.appendChild(viewButton);
        buttons.appendChild(itineraryButton);
        buttons.appendChild(addMembersButton);
	buttons.appendChild(editTripsButton);

        details.appendChild(title);
        details.appendChild(dates);
        details.appendChild(members);

        card.appendChild(details);
        card.appendChild(buttons);

        tripsDiv.appendChild(card);
    }
}

function autoPopulateFriends() {
	fetch("/autoPopulateFriends")
	.then(function (response) {
		checkSession(response);
		if (!response.ok) {
			return response.json().then(function (data) {
				throw new Error(data.error || "Could not load data");
			});
		}
		return response.json();
	}).then(function (body) {
		let contents = body.contents;
		autoFriends.textContent = "";
		for (let [key, value] of Object.entries(contents)) {
			let option = document.createElement("option");
			option.value = value["username"];
			autoFriends.append(option);	
		}
	})
}

function populateEditForm(tripId) {
	let route = "/populateEditForm?tripId=" + tripId
	fetch(route)
	.then(function (response) {
		checkSession(response);
		if (!response.ok) {
			return response.json().then(function (data) {
				throw new Error(data.error || "Could not load data");
			});
		}
		return response.json();
	}).then(function (body) {
		let contents = body.contents[0];
		let name = contents.name;
		let destination = contents.destination;
		let startDate = contents.start_date;
		let endDate = contents.end_date;

		let budget = contents.starting_budget;

		document.getElementById("editTripName").value = name;
		document.getElementById("editDestination").value = destination;
		document.getElementById("editStartDate").value = startDate.slice(0, 10);
		document.getElementById("editEndDate").value = endDate.slice(0, 10);
		document.getElementById("editBudget").value = budget;
	})
}

submitEditTrip.addEventListener("click", function () {
	let tripId = editTripForm.dataset.tripId;
	fetch("/submitEditTrip", {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify({
			tripId: tripId,
			name: document.getElementById("editTripName").value,
			destination: document.getElementById("editDestination").value,
			startDate: document.getElementById("editStartDate").value,
			endDate: document.getElementById("editEndDate").value,
			budget: document.getElementById("editBudget").value
		}),
	}).then(function (response) {
		checkSession(response);
		if (!response.ok) {
			return response.json().then(function (data) {
				throw new Error(data.error || "Could not submit edits");
			});
		}
		
		return response.json();
	}).then(function (body) {
		editTripModal.style.display = "none";
		editTripForm.reset();
		loadTrips();

		// Show success message
		document.getElementById("successText").textContent = "Trip edited successfully.";
		document.getElementById("successMessage").style.display = "flex";
		setTimeout(function () {
		    document.getElementById("successMessage").style.display = "none";
		}, 3000);

	});
});

deleteEditTrip.addEventListener("click", function () {
	let tripId = editTripForm.dataset.tripId;
	fetch("/deleteEditTrip", {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify({
			tripId: tripId
		}),
	}).then(function (response) {
		checkSession(response);
		if (!response.ok) {
			return response.json().then(function (data) {
				throw new Error(data.error || "Could not delete");
			});
		}
		
		return response.json();
	}).then(function (body) {
		editTripModal.style.display = "none";
		editTripForm.reset();
		loadTrips();

		// Show success message
		document.getElementById("successText").textContent = "Deleted successfully.";
		document.getElementById("successMessage").style.display = "flex";
		setTimeout(function () {
		    document.getElementById("successMessage").style.display = "none";
		}, 3000);

	});
});

// Switch between active and past trips
activeTab.addEventListener("click", function () {
    selectedTab = "active";
    activeTab.classList.add("active-tab");
    pastTab.classList.remove("active-tab");
    displayTrips();
});

pastTab.addEventListener("click", function () {
    selectedTab = "past";
    pastTab.classList.add("active-tab");
    activeTab.classList.remove("active-tab");
    displayTrips();
});

 // Add a member to an existing trip
membersForm.addEventListener("submit", function (event) {
    event.preventDefault();

    let username = document.getElementById("memberUsername").value.trim();

    if (username === "") {
        membersMessage.textContent = "Please enter a username";
        return;
    }

    let addButton = document.getElementById("addMember");
    addButton.disabled = true;

    fetch("/trips/" + selectedTripId + "/members", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            username: username
        })
    })
    .then(function (response) {
        checkSession(response);
        if (!response.ok) {
            return response.json().then(function (data) {
                throw new Error(data.error || "Could not add member");
            });
        }

        return response.json();
    })
    .then(function () {
        membersModal.style.display = "none";
        membersForm.reset();
        loadTrips();

        // Show success message
        document.getElementById("successText").textContent = username + " added successfully.";
        document.getElementById("successMessage").style.display = "flex";
        setTimeout(function () {
            document.getElementById("successMessage").style.display = "none";
        }, 3000);
    })
    .catch(function (error) {
        membersMessage.textContent = error.message;
    })
    .finally(function () {
        addButton.disabled = false;
    });
});

// Close success message
document.getElementById("closeSuccess").addEventListener("click", function () {
    document.getElementById("successMessage").style.display = "none";
});
