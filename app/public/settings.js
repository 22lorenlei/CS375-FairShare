let email = document.getElementById("email");
let username = document.getElementById("username");
let currentPassword = document.getElementById("current-password");
let newPassword = document.getElementById("new-password");
let confirmPassword = document.getElementById("confirm-password");
let messageDisplay = document.getElementById("message-display");
let passwordMessage = document.getElementById("password-message");
let friendMessage = document.getElementById("friend-message");
let friendsInput = document.getElementById("friends-input");

let usernameForm = document.getElementById("username-form");
let passwordForm = document.getElementById("password-form");
let friendsForm = document.getElementById("add-friends-form");

let accountButton = document.getElementById("account-info");
let accountDropdown = document.getElementById("account-dropdown");
let usernameButton = document.getElementById("btn-username");
let passwordButton = document.getElementById("btn-password");
let paymentButton = document.getElementById("payment-preferences");
let friendsButton = document.getElementById("friends");
let mailButton = document.getElementById("mail");

let usernamePanel = document.getElementById("show-username");
let passwordPanel = document.getElementById("show-password");
let paymentPanel = document.getElementById("show-payment-preferences");
let friendsPanel = document.getElementById("show-friends")
let mailPanel = document.getElementById("show-mail");

let friendsTable = document.getElementById("current-friends-table");
let friendsTableMessage = document.getElementById("friends-table-message");
let incomingFriendsTable = document.getElementById("incoming-friends-table");
let incomingFriendsTableMessage = document.getElementById("incoming-friends-table-message");
let friendFeedback = document.getElementById("friendFeedback");

let paymentForm = document.getElementById("payment-form");
let cardName = document.getElementById("card-name");
let cardNumber = document.getElementById("card-number");
let cardExpiry = document.getElementById("card-expiry");
let paymentMessage = document.getElementById("payment-message");
let savedMethodsList = document.getElementById("saved-methods-list");

paymentForm.addEventListener("submit", (event) => {
    event.preventDefault();
    paymentMessage.innerText = "";

    let last4 = cardNumber.value.slice(-4);

    let cardDiv = document.createElement("div");
    cardDiv.className = "payment-card";

    let infoDiv = document.createElement("div");
    infoDiv.className = "payment-card-info";

    let title = document.createElement("div");
    title.className = "payment-card-title";
    title.innerText = "Card •••• " + last4;

    let sub = document.createElement("div");
    sub.className = "payment-card-sub";
    sub.innerText = cardName.value + " • Expires " + cardExpiry.value;

    infoDiv.append(title, sub);

    let removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "card-action-btn card-remove-btn";
    removeBtn.innerText = "Remove";
    removeBtn.addEventListener("click", () => {
        cardDiv.remove();
    });

    cardDiv.append(infoDiv, removeBtn);
    savedMethodsList.append(cardDiv);

    paymentForm.reset();
    paymentMessage.innerText = "Payment method added!";
    paymentMessage.style.color = "green";
});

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
            messageDisplay.textContent = error.message;
            button.disabled = false;
        });
    });
})
.catch(function (error) {
    console.log(error);
});

accountButton.addEventListener("click", () => { accountDropdown.classList.toggle("hidden"); });
usernameButton.addEventListener("click", () => { 
    usernamePanel.classList.toggle("hidden"); 
    passwordPanel.classList.add("hidden");
    paymentPanel.classList.add("hidden");
    friendsPanel.classList.add("hidden");
    mailPanel.classList.add("hidden");
});
passwordButton.addEventListener("click", () => { 
    passwordPanel.classList.toggle("hidden"); 
    usernamePanel.classList.add("hidden");
    paymentPanel.classList.add("hidden");
    friendsPanel.classList.add("hidden"); 
    mailPanel.classList.add("hidden");
});
paymentButton.addEventListener("click", () => { 
    paymentPanel.classList.toggle("hidden"); 
    usernamePanel.classList.add("hidden");
    passwordPanel.classList.add("hidden");
    friendsPanel.classList.add("hidden"); 
    mailPanel.classList.add("hidden");
});
friendsButton.addEventListener("click", () => { 
    friendsPanel.classList.toggle("hidden"); 
    usernamePanel.classList.add("hidden");
    passwordPanel.classList.add("hidden");
    paymentPanel.classList.add("hidden");
    mailPanel.classList.add("hidden");
});
mailButton.addEventListener("click", () => { 
    mailPanel.classList.toggle("hidden");
    usernamePanel.classList.add("hidden");
    passwordPanel.classList.add("hidden");
    paymentPanel.classList.add("hidden");
    friendsPanel.classList.add("hidden"); 
});

usernameForm.addEventListener("submit", (event) => {
    event.preventDefault();
    messageDisplay.innerText = "";

    fetch("/account/username", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            username: username.value,
        })
    }).then((response) => {
       response.json().then((body) => {
            console.log(body)

            if (response.status === 200) {
                messageDisplay.innerText = body.message;
                messageDisplay.style.color = "green"; 
            } else {
                messageDisplay.innerText = body.message;
                messageDisplay.style.color = "red";
            }
            
        });
    });
});

passwordForm.addEventListener("submit", (event) => {
    passwordMessage.innerText = "";

    event.preventDefault();

    if (newPassword.value !== confirmPassword.value) {
        passwordMessage.innerText = "Passwords don't match!"
        passwordMessage.style.color = "red";
        return;
    };

    
    fetch("/account/password", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            currentPassword: currentPassword.value,
            newPassword: newPassword.value,
        })
    }).then((response) => {
       response.json().then((body) => {
            console.log(body)

            if (response.status === 200) {
                passwordMessage.innerText = body.message;
                passwordMessage.style.color = "green"; 
            } else {
                passwordMessage.innerText = body.message;
                passwordMessage.style.color = "red";
            }
            
        });
    });
    
});

friendsForm.addEventListener("submit", (event) => {		
	friendMessage.innerText = "";

	event.preventDefault();	

	let friendEmail = friendsInput.value;
	console.log(friendEmail);

	fetch("/account/addFriends", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			friendInput: friendEmail
		})
	}).then((response) => {
		return response.json();
	}).then((body) => {
		if (body.status === 200) {
			friendMessage.innerText = body.message;
			friendMessage.style.color = "green";
		} else {
			friendMessage.innerText = body.message;
			friendMessage.style.color = "red";
		}
	});
});

friendsButton.addEventListener("click", (event) => {
	friendsTable.innerHTML = "";
	friendsTableMessage.innerText = "";

	fetch("/account/getFriends", {
		method: "GET",
		headers: {
			"Accept": "application/json"
		},
	}).then((response) => {
		return response.json();
	}).then((body) => {
		if (body.message === "Success") {
			let contents = body.contents;
			console.log(contents);
			for (let content of contents) {
				let tr = document.createElement("tr");
				let nameTd = document.createElement("td");
				let deleteTd = document.createElement("td");
				nameTd.textContent = content["username"];
				let deleteDiv = document.createElement("div");
				deleteDiv.style.textAlign = "right";
				let deleteButton = document.createElement("button");
				deleteButton.classList.add("dark-button");
				deleteButton.classList.add("delete-button-friends");
				deleteButton.textContent = "Delete";
				deleteButton.dataset.id = content["id"];
				deleteDiv.append(deleteButton);
				tr.append(nameTd);
				tr.append(deleteDiv);
				friendsTable.append(tr);
			}
		} else {
			friendsTableMessage.innerText = body.message;
			friendsTableMessage.style.color = "red";
		}
	});
});

mailButton.addEventListener("click", (event) => {
	incomingFriendsTable.innerHTML = "";
	incomingFriendsTableMessage.innerHTML = "";

	fetch("/account/getFriendRequests", {
		method: "GET",
		headers: {
			"Accept": "application/json"
		},
	}).then((response) => {
		return response.json();
	}).then((body) => {
		if (body.message === "Success") {
			let contents = body.contents;
			console.log(contents);
			for (let content of contents) {
				let tr = document.createElement("tr");
				let nameTd = document.createElement("td");
				let emailTd = document.createElement("td");
				let acceptTd = document.createElement("td");
				let declineTd = document.createElement("td");
				nameTd.textContent = content["username"];
				emailTd.textContent = content["email"];
				
				let acceptButton = document.createElement("button");
				let declineButton = document.createElement("button");

				acceptButton.textContent = "Accept";
				declineButton.textContent = "Decline";
				acceptButton.classList.add("accept-friend-button");
				acceptButton.classList.add("dark-button");
				declineButton.classList.add("decline-friend-button");
				declineButton.classList.add("dark-button");
				acceptButton.dataset.id = content["id"];
				declineButton.dataset.id = content["id"];
				acceptTd.append(acceptButton);
				declineTd.append(declineButton);

				tr.append(nameTd);
				tr.append(emailTd);
				tr.append(acceptTd);
				tr.append(declineTd);
				incomingFriendsTable.append(tr);
			}
		} else {
			incomingFriendsTableMessage.innerText = body.message;
			incomingFriendsTableMessage.style.color = "red";
		}
	});
});

incomingFriendsTable.addEventListener("click", (event) => {

	let acceptButton = event.target.closest(".accept-friend-button");
	let declineButton = event.target.closest(".decline-friend-button");

	if (acceptButton) {
		let id = acceptButton.dataset.id;
		let row = acceptButton.closest("tr");
		acceptFriendRequest(id, row);
	} else if (declineButton) {
		let id = declineButton.dataset.id;
		let row = declineButton.closest("tr");
		declineFriendRequest(id, row);
	}
});

function acceptFriendRequest(id, row) {
	incomingFriendsTableMessage.innerHTML = "";

	fetch("/account/acceptFriendRequest", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			id: id
		})
	}).then((response) => {
		return response.json();
	}).then((body) => {
		if (body.message === "Success") {
			row.remove();
		} else {
			incomingFriendsTableMessage.innerText = body.message;
			incomingFriendsTableMessage.style.color = "red";
		}
	});
};

function declineFriendRequest(id, row) {
	incomingFriendsTableMessage.innerHTML = "";

	fetch("/account/declineFriendRequest", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			id: id
		})
	}).then((response) => {
		return response.json();
	}).then((body) => {
		if (body.message === "Success") {
			row.remove();
		} else {
			incomingFriendsTableMessage.innerText = body.message;
			incomingFriendsTableMessage.style.color = "red";
		}
	});
};

friendsTable.addEventListener("click", (event) => {
	let deleteButton = event.target.closest(".delete-button-friends");
	if (deleteButton) {
		let id = deleteButton.dataset.id;
		let row = deleteButton.closest("tr");
		deleteFriend(id, row);
	}
});

function deleteFriend(id, row) {
	friendFeedback.textContent = "";

	fetch("/account/deleteFriend", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			id: id
		})
	}).then((response) => {
		return response.json();
	}).then((body) => {
		console.log(body.message);
		if (body.message === "Success") {
			row.remove();
		} else {
			friendFeedback.textContent = body.message;
			friendFeedback.style.color = "red";
		}
	});
};
