// Shared by the form preview and server. Amounts are calculated in whole cents.
(function (root) {
    function moneyCents(value) {
        if (typeof value !== "string" || !/^\d{1,8}(\.\d{1,2})?$/.test(value)) {
            throw new Error("Enter amounts with at most two decimal places.");
        }

        let parts = value.split(".");
        let dollars = Number(parts[0]) * 100;
        let cents = Number((parts[1] || "").padEnd(2, "0"));

        return dollars + cents;
    }

    // Allocate all cents, with member ID breaking ties between equal remainders.
    function allocate(total, weights) {
        let sum = weights.reduce(function (totalWeight, row) {
            return totalWeight + row.weight;
        }, 0);

        if (!sum) {
            return weights.map(function (row) {
                return { id: row.id, amount: 0 };
            });
        }

        let rows = weights.map(function (row) {
            let product = BigInt(total) * BigInt(row.weight);
            return {
                id: row.id,
                amount: Number(product / BigInt(sum)),
                remainder: product % BigInt(sum)
            };
        });
        let allocated = rows.reduce(function (amount, row) {
            return amount + row.amount;
        }, 0);

        rows.sort(function (a, b) {
            if (a.remainder === b.remainder) {
                return a.id - b.id;
            }
            return a.remainder > b.remainder ? -1 : 1;
        });

        for (let i = 0; i < total - allocated; i++) {
            rows[i].amount++;
        }

        return new Map(rows.map(function (row) {
            return [row.id, row.amount];
        }));
    }

    function calculate(items, tax = "0", tip = "0") {
        if (!Array.isArray(items) || !items.length || items.length > 100) {
            throw new Error("Add between 1 and 100 items.");
        }

        let shares = new Map();
        let subtotal = 0;
        let normalized = items.map(function (item) {
            if (!item ||
                typeof item.name !== "string" ||
                !item.name.trim() ||
                item.name.length > 150 ||
                !Number.isInteger(item.quantity) ||
                item.quantity < 1 ||
                item.quantity > 999 ||
                !Array.isArray(item.members) ||
                !item.members.length ||
                item.members.length > 200 ||
                item.members.some(function (id) { return !Number.isSafeInteger(id) || id < 1; }) ||
                new Set(item.members).size !== item.members.length) {
                throw new Error("Every item needs a name, quantity (1–999), and at least one selected member.");
            }

            let unit = moneyCents(item.unitPrice);
            if (unit <= 0) {
                throw new Error("Item prices must be greater than zero.");
            }

            let total = unit * item.quantity;
            subtotal += total;
            let weights = item.members.map(function (id) {
                return { id: id, weight: 1 };
            });
            let amounts = allocate(total, weights);
            let allocations = Array.from(amounts, function (entry) {
                shares.set(entry[0], (shares.get(entry[0]) || 0) + entry[1]);
                return { id: entry[0], amount: entry[1] };
            });

            return {
                name: item.name.trim(),
                quantity: item.quantity,
                unitPrice: (unit / 100).toFixed(2),
                totalCents: total,
                members: item.members.slice().sort(function (a, b) { return a - b; }),
                allocations: allocations
            };
        });

        let taxCents = moneyCents(tax);
        let tipCents = moneyCents(tip);
        let total = subtotal + taxCents + tipCents;
        if (total > 9999999999) {
            throw new Error("Receipt total cannot exceed $99,999,999.99.");
        }

        let weights = Array.from(shares, function (entry) {
            return { id: entry[0], weight: entry[1] };
        });
        let taxes = allocate(taxCents, weights);
        let tips = allocate(tipCents, weights);

        return {
            items: normalized,
            subtotalCents: subtotal,
            taxCents: taxCents,
            tipCents: tipCents,
            totalCents: total,
            shares: weights.sort(function (a, b) { return a.id - b.id; }).map(function (row) {
                return {
                    userId: row.id,
                    itemsCents: row.weight,
                    taxCents: taxes.get(row.id),
                    tipCents: tips.get(row.id),
                    totalCents: row.weight + taxes.get(row.id) + tips.get(row.id)
                };
            })
        };
    }

    let api = { calculate, moneyCents };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    } else {
        root.ReceiptMath = api;
    }
})(typeof window !== "undefined" ? window : globalThis);
