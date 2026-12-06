let membersTable = document.getElementById("membersTable"); 
let tripId = Number(new URLSearchParams(window.location.search).get("tripId"));
let inviteMembersButton = document.getElementById("inviteMembersButton");
let feedbackDiv = document.getElementById("feedbackDiv");
let closeFeedback = document.getElementById("closeFeedback");

function checkResponse(response, message) {                                     
    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Please log in first");
    }                                                                           if (!response.ok) {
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

function populateMembersTable() {
	fetch("/populateMembers", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			tripId: tripId
		}),
	}).then(function (response) { 
		return checkResponse(response, "Could not populate table");
	}).then(function (data) {
		console.log(data.contents);
		contents = data.contents;
		membersTable.textContent = "";
		for (let content of contents) {
			console.log(content);
			let tr = document.createElement("tr");
			let tdName = document.createElement("td");
			let tdDelete = document.createElement("td");
			let deleteButton = document.createElement("button");
			let deleteDiv = document.createElement("div");
			deleteDiv.style.textAlign = "right";
			deleteButton.className = "view-button delete-member";
			deleteButton.textContent = "Delete";
			deleteButton.dataset.id = content["id"];
			deleteDiv.append(deleteButton);
			tdName.textContent = content.username;
			tdDelete.append(deleteDiv);
			tr.append(tdName);
			tr.append(tdDelete);
			membersTable.append(tr);
		}
	}).catch(function (error) {
		console.log(error);
	});
}

membersTable.addEventListener("click", function () {
	let deleteButton = event.target.closest(".delete-member");	
	if (deleteButton) {
		let id = deleteButton.dataset.id;
		let row = deleteButton.closest("tr");
		deleteMember(id, row);
	}
});

function deleteMember(id, row) {
	fetch("/deleteMember", {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify({
			tripId: tripId,
			memberId: id
		}),
	}).then(function (response) {
		return checkResponse(response, "Could not delete member");
	}).then(function (body) {
		let deleteSelf = body.deleteSelf;
		row.remove();
		if (deleteSelf) {
			document.getElementById("feedbackText").textContent = "You deleted yourself. Going back to home page";
			document.getElementById("feedbackDiv").style.display = "flex";
			setTimeout(function () {
			    document.getElementById("feedbackDiv").style.display = "none";
			    document.getElementById("tripPage").click();
			}, 3000);
		}
	});
}

closeFeedback.addEventListener("click", function () {
	feedbackDiv.style.display = "none";
});


loadNavbar();
loadTripNavigation("members");
populateMembersTable();

