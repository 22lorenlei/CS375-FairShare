let receiptParams = new URLSearchParams(window.location.search);
let tripId = receiptParams.get("tripId") || receiptParams.get("id");
let tripData;
let money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD"
});

let pageMessage = document.getElementById("pageMessage");
let editor = document.getElementById("receiptEditor");
let viewer = document.getElementById("receiptViewer");
let receiptForm = document.getElementById("receiptForm");
let itemsDiv = document.getElementById("receiptItems");
let formMessage = document.getElementById("receiptFormMessage");
let saving = false;
let editingId = null;
let receiptEvents = [];

// Helpers for creating receipt content safely.
function element(tag, text, className) {
    let node = document.createElement(tag);

    if (text !== undefined) {
        node.textContent = text;
    }

    if (className) {
        node.className = className;
    }

    return node;
}

function username(id) {
    let member = tripData.members.find(function (person) {
        return person.id === Number(id);
    });

    return member ? member.username : "Former member";
}

function dollars(cents) {
    return money.format(cents / 100);
}

function dateText(date) {
    return new Date(date + "T00:00:00").toLocaleDateString("en-US");
}

function apiPath(id) {
    return "/trips/" + tripId + "/receipts" + (id ? "/" + id : "");
}

function action(text, handler, className) {
    let button = element("button", text, className || "view-button");
    button.type = "button";
    button.addEventListener("click", handler);
    return button;
}

function labeled(text, input) {
    let label = element("label", text);
    label.appendChild(input);
    return label;
}

async function request(url, options) {
    let response = await fetch(url, options);

    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Please log in again.");
    }

    let data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Could not load receipts.");
    }

    return data;
}

// Load the shared navbar and connect Log Out.
fetch("/navbar.html")
.then(function (response) {
    if (!response.ok) {
        throw new Error("Could not load navigation.");
    }

    return response.text();
})
.then(function (html) {
    let documentCopy = new DOMParser().parseFromString(html, "text/html");
    let nav = documentCopy.querySelector("nav");
    document.getElementById("navbar").appendChild(nav);

    document.getElementById("logout").addEventListener("click", async function () {
        this.disabled = true;

        try {
            await request("/logout", { method: "POST" });
            window.location.replace("/login.html");
        } catch (error) {
            pageMessage.textContent = error.message;
            this.disabled = false;
        }
    });
})
.catch(function (error) {
    pageMessage.textContent = error.message;
});

// Display the trip's saved receipts.
async function loadReceipts() {
    let data = await request(apiPath());
    let list = document.getElementById("receiptList");
    list.replaceChildren();

    pageMessage.textContent = data.receipts.length
        ? ""
        : "No receipts yet. Add your first receipt.";

    data.receipts.forEach(function (receipt) {
        let card = element("article", undefined, "receipt-panel receipt-card");
        let info = element("div");
        let description = dateText(receipt.date) + " · " + receipt.category +
            " · Paid by " + receipt.payer;

        info.append(
            element("h3", receipt.title),
            element("p", description)
        );

        if (receipt.has_photo) {
            info.appendChild(element("span", "Photo attached", "receipt-muted"));
        }

        let controls = element("div", undefined, "receipt-card-actions");
        let viewButton = action("View Receipt", function () {
            openReceipt(receipt.id);
        });

        controls.append(
            element("strong", money.format(Number(receipt.total))),
            viewButton
        );

        card.append(info, controls);
        list.appendChild(card);
    });
}

function itemValues() {
    return Array.from(itemsDiv.children).map(function (row) {
        return {
            name: row.querySelector('[data-field="name"]').value.trim(),
            quantity: Number(row.querySelector('[data-field="quantity"]').value),
            unitPrice: row.querySelector('[data-field="price"]').value,
            members: Array.from(row.querySelectorAll('input[type="checkbox"]:checked')).map(function (box) {
                return Number(box.value);
            })
        };
    });
}

function calculateForm() {
    return ReceiptMath.calculate(
        itemValues(),
        document.getElementById("receiptTax").value,
        document.getElementById("receiptTip").value
    );
}

function summary(data, container, payer) {
    container.appendChild(element("h3", "Receipt total"));
    let totals = element("dl", undefined, "receipt-totals");
    let amounts = [
        ["Subtotal", data.subtotalCents],
        ["Tax", data.taxCents || 0],
        ["Tip", data.tipCents || 0],
        ["Total", data.totalCents]
    ];

    amounts.forEach(function (row) {
        totals.append(element("dt", row[0]), element("dd", dollars(row[1])));
    });
    container.appendChild(totals);

    if (!data.shares) {
        container.appendChild(element("p", "This receipt has no member assignments yet. Its creator can edit it to add splits.", "receipt-muted"));
        return;
    }

    container.appendChild(element("h3", "Per-person breakdown"));
    let rows = data.shares.map(function (share) {
        return [
            username(share.userId),
            dollars(share.itemsCents),
            dollars(share.taxCents),
            dollars(share.tipCents),
            dollars(share.totalCents),
            share.userId === Number(payer) ? "Payer's own share" : dollars(share.totalCents)
        ];
    });
    container.appendChild(makeTable(["Member", "Items", "Tax", "Tip", "Total share", "Owes payer"], rows));
    container.appendChild(element("p", "Amounts owed are to " + username(payer) + ". Payment tracking is not included here.", "receipt-muted"));
}

function makeTable(headers, rows) {
    let scroll = element("div", undefined, "receipt-table-scroll");
    let table = element("table");
    let head = element("thead");
    let header = element("tr");
    let body = element("tbody");

    headers.forEach(function (text) {
        header.appendChild(element("th", text));
    });
    head.appendChild(header);

    rows.forEach(function (values) {
        let row = element("tr");

        values.forEach(function (text) {
            row.appendChild(element("td", text));
        });

        body.appendChild(row);
    });

    table.append(head, body);
    scroll.appendChild(table);
    return scroll;
}

function updatePreview() {
    let preview = document.getElementById("receiptPreview");
    preview.replaceChildren();

    try {
        let totals = calculateForm();
        summary(totals, preview, document.getElementById("receiptPaidBy").value);
    } catch (error) {
        preview.appendChild(element("p", error.message, "receipt-muted"));
    }
}

// Add a blank item row to the receipt form.
function addItem(item) {
    if (itemsDiv.children.length >= 100) {
        formMessage.textContent = "Maximum 100 items.";
        return;
    }

    item = item || { name: "", quantity: 1, unitPrice: "", members: [] };
    let row = element("fieldset", undefined, "receipt-item");
    row.appendChild(element("legend", "Receipt item"));

    let fields = element("div", undefined, "receipt-item-fields");
    let inputs = [
        { label: "Item name", field: "name", type: "text", value: item.name },
        { label: "Quantity", field: "quantity", type: "number", value: item.quantity },
        { label: "Price per item ($)", field: "price", type: "number", value: item.unitPrice }
    ];

    inputs.forEach(function (entry) {
        let input = document.createElement("input");
        input.type = entry.type;
        input.dataset.field = entry.field;
        input.value = entry.value;
        input.required = true;

        if (entry.field === "name") {
            input.maxLength = 150;
        } else if (entry.field === "quantity") {
            input.min = "1";
            input.max = "999";
            input.step = "1";
        } else {
            input.min = "0.01";
            input.max = "99999999.99";
            input.step = "0.01";
        }

        fields.appendChild(labeled(entry.label, input));
    });

    let removeButton = action("Remove Item", function () {
        row.remove();
        updatePreview();
    }, "receipt-delete");

    let members = element("div", undefined, "receipt-member-options");
    tripData.members.forEach(function (member) {
        let checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = member.id;
        checkbox.checked = (item.members || []).includes(member.id);

        let label = element("label");
        label.append(checkbox, document.createTextNode(member.username));
        members.appendChild(label);
    });

    let everyoneButton = action("Select everyone", function () {
        members.querySelectorAll("input").forEach(function (box) {
            box.checked = true;
        });
        updatePreview();
    }, "receipt-text-button");

    row.append(
        fields,
        element("p", "Shared equally by:", "receipt-muted"),
        members,
        everyoneButton,
        removeButton
    );
    itemsDiv.appendChild(row);
    updatePreview();
}

document.getElementById("receiptEvent").addEventListener("change", function () {
    let event = receiptEvents.find(function (item) {
        return item.id === Number(this.value);
    }, this);
    if (!event) return;
    document.getElementById("receiptTitle").value = event.event_name || "";
    if (event.date) document.getElementById("receiptDate").value = event.date;
    let category = event.expense_category || ({
        flight: "Transportation", hotel: "Lodging", food: "Food",
        excursion: "Activities", activity: "Activities", activities: "Activities"
    })[String(event.category).toLowerCase()] || "Other";
    document.getElementById("receiptCategory").value = category;
    if (event.paid_by) document.getElementById("receiptPaidBy").value = event.paid_by;
});

async function showEditor(receipt) {
    try {
        let result = await request("/trips/" + tripId + "/receipt-events");
        receiptEvents = result.events;
    } catch (error) {
        pageMessage.textContent = error.message;
        return;
    }
    editingId = receipt ? receipt.id : null;
    receiptForm.reset();
    itemsDiv.replaceChildren();
    formMessage.textContent = "";
    document.getElementById("receiptEditorTitle").textContent = receipt ? "Edit Receipt" : "Add Receipt";
    document.getElementById("receiptTitle").value = receipt ? receipt.title : "";
    document.getElementById("receiptCategory").value = receipt ? receipt.category : "Food";

    let today = new Date();
    let year = today.getFullYear();
    let month = String(today.getMonth() + 1).padStart(2, "0");
    let day = String(today.getDate()).padStart(2, "0");
    document.getElementById("receiptDate").value = receipt ? receipt.date : year + "-" + month + "-" + day;

    let payer = document.getElementById("receiptPaidBy");
    payer.replaceChildren();
    tripData.members.forEach(function (member) {
        let option = element("option", member.username);
        option.value = member.id;
        payer.appendChild(option);
    });
    payer.value = receipt ? receipt.paid_by : tripData.userId;
    document.getElementById("receiptTax").value = receipt ? ((receipt.breakdown.taxCents || 0) / 100).toFixed(2) : "0";
    document.getElementById("receiptTip").value = receipt ? ((receipt.breakdown.tipCents || 0) / 100).toFixed(2) : "0";
    document.getElementById("currentReceiptPhoto").hidden = !receipt || !receipt.has_photo;

    if (receipt && receipt.has_photo) {
        document.getElementById("currentReceiptPhotoLink").href = apiPath(receipt.id) + "/photo";
    }

    if (receipt) {
        receipt.items.forEach(addItem);
    } else {
        addItem();
    }
    let eventSelect = document.getElementById("receiptEvent");
    eventSelect.replaceChildren(element("option", "No linked event"));
    eventSelect.firstChild.value = "";
    receiptEvents.forEach(function (event) {
        if (event.receipt_id && (!receipt || event.receipt_id !== receipt.id)) {
            return;
        }
        let option = element("option", event.event_name + " · " + (event.date || "No date") + " · " + event.category);
        option.value = event.id;
        eventSelect.appendChild(option);
    });
    eventSelect.value = receipt && receipt.event_id ? receipt.event_id : "";
    eventSelect.disabled = Boolean(receipt);
    editor.showModal();
}

document.getElementById("addReceipt").addEventListener("click", function () {
    if (tripData) {
        showEditor();
    }
});

document.getElementById("addReceiptItem").addEventListener("click", function () {
    addItem();
});

document.getElementById("closeReceiptEditor").addEventListener("click", function () {
    if (!saving) {
        editor.close();
    }
});

document.getElementById("closeReceiptViewer").addEventListener("click", function () {
    viewer.close();
});

editor.addEventListener("cancel", function (event) {
    if (saving) {
        event.preventDefault();
    }
});

receiptForm.addEventListener("input", updatePreview);

document.getElementById("receiptPhoto").addEventListener("change", function () {
    if (this.files.length) {
        document.getElementById("removeReceiptPhoto").checked = false;
    }
});

function readPhoto(file) {
    return new Promise(function (resolve, reject) {
        if (!file) {
            resolve(null);
            return;
        }
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
            reject(new Error("Choose a JPG, PNG, or WebP photo under 5 MB."));
            return;
        }

        let reader = new FileReader();
        reader.onload = function () {
            resolve(reader.result);
        };
        reader.onerror = function () {
            reject(new Error("Could not read receipt photo."));
        };
        reader.readAsDataURL(file);
    });
}

// Save the receipt and let the server create its linked expense.
receiptForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    if (saving) {
        return;
    }

    formMessage.textContent = "";
    let button = document.getElementById("saveReceipt");

    try {
        calculateForm();
        saving = true;
        button.disabled = true;

        let body = {
            eventId: document.getElementById("receiptEvent").value || null,
            title: document.getElementById("receiptTitle").value.trim(),
            date: document.getElementById("receiptDate").value,
            category: document.getElementById("receiptCategory").value,
            paidBy: Number(document.getElementById("receiptPaidBy").value),
            items: itemValues(),
            tax: document.getElementById("receiptTax").value,
            tip: document.getElementById("receiptTip").value,
            removePhoto: document.getElementById("removeReceiptPhoto").checked,
            photo: await readPhoto(document.getElementById("receiptPhoto").files[0])
        };

        let result = await request(apiPath(editingId), {
            method: editingId ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });

        editor.close();

        try {
            await loadReceipts();
            await openReceipt(result.id);
        } catch (error) {
            pageMessage.textContent = "Receipt saved. Reload to refresh receipts.";
        }
    } catch (error) {
        formMessage.textContent = error.message;
    } finally {
        saving = false;
        button.disabled = false;
    }
});

async function openReceipt(id) {
    try {
        let receipt = await request(apiPath(id));
        let details = document.getElementById("receiptDetails");
        details.replaceChildren();

        let title = element("h2", receipt.title);
        title.id = "receiptViewTitle";

        let description = dateText(receipt.date) + " · " + receipt.category +
            " · Paid by " + username(receipt.paid_by);
        details.append(title, element("p", description, "receipt-muted"));

        let rows = receipt.items.map(function (item) {
            return [
                item.name,
                item.quantity,
                money.format(Number(item.unitPrice)),
                dollars(item.totalCents),
                item.allocations ? item.allocations.map(function (part) {
                    return username(part.id) + ": " + dollars(part.amount);
                }).join(", ") : "Not assigned"
            ];
        });

        details.appendChild(makeTable(["Item", "Qty", "Unit price", "Total", "Assigned shares"], rows));
        summary(receipt.breakdown, details, receipt.paid_by);

        if (receipt.has_photo) {
            let link = element("a", "Open receipt photo");
            link.href = apiPath(id) + "/photo";
            link.target = "_blank";
            link.rel = "noopener";

            let photo = document.createElement("img");
            photo.src = link.href;
            photo.alt = "Receipt photo: " + receipt.title;
            photo.className = "receipt-photo";
            details.append(link, photo);
        }

        if (receipt.created_by === tripData.userId) {
            let controls = element("div", undefined, "receipt-card-actions");
            controls.appendChild(action("Edit Receipt", function () {
                viewer.close();
                showEditor(receipt);
            }));
            controls.appendChild(action("Delete Receipt", async function () {
                if (!window.confirm('Delete "' + receipt.title + '" and its linked expense? This cannot be undone.')) {
                    return;
                }

                this.disabled = true;
                try {
                    await request(apiPath(id), { method: "DELETE" });
                    viewer.close();
                    await loadReceipts();
                } catch (error) {
                    details.appendChild(element("p", error.message));
                    this.disabled = false;
                }
            }, "receipt-delete"));
            details.appendChild(controls);
        }

        if (!viewer.open) {
            viewer.showModal();
        }
    } catch (error) {
        pageMessage.textContent = error.message;
    }
}

async function initialize() {
    if (!tripId ||
        !/^\d+$/.test(tripId) ||
        !Number.isSafeInteger(Number(tripId)) ||
        Number(tripId) < 1) {
        pageMessage.textContent = "Choose a trip from My Trips to continue.";
        return;
    }

    receiptParams.set("tripId", tripId);
    history.replaceState(null, "", location.pathname + "?" + receiptParams.toString());
    loadTripNavigation("receipts");

    try {
        tripData = await request("/trips/" + tripId);
        document.title = "FairShare - " + tripData.trip.name + " Receipts";
        document.getElementById("addReceipt").disabled = false;
        await loadReceipts();

        let receiptId = receiptParams.get("receiptId");

        if (receiptId && /^\d+$/.test(receiptId)) {
            await openReceipt(receiptId);
        }
    } catch (error) {
        pageMessage.textContent = error.message;
    }
}

initialize();
